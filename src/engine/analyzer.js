// Static and dynamic pre-flight analyzer for Tari Ootle L2 transaction manifests.
// Computes instruction fee weights, detects engine execution hazards before broadcast,
// models on-chain vs. shielded privacy exposure, and derives cryptographic SHA-256 receipts.

import { VERIFIED_MAINNET_TEMPLATES } from "./presets.js";

const BASE_TX_WEIGHT = 240;
const PER_INSTRUCTION_WEIGHT = 65;
const CONFIDENTIAL_PROOF_WEIGHT = 310;
const BURN_CLAIM_WEIGHT = 420;

/**
 * Evaluates a Tari Ootle manifest configuration against fee-intent, template-allowlist,
 * and privacy-leakage invariants.
 */
export function analyzeManifest(context) {
  const source = String(context.manifestCode || "");
  const lines = source
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("//"));

  const metrics = computeFeeMetrics({
    lines,
    source,
    maxFee: Number(context.maxFee || 0),
    stealthMode: Boolean(context.stealthMode),
  });

  const findings = collectFindings({
    source,
    metrics,
    intentAmount: Number(context.intentAmount || 0),
    targetTemplate: String(context.targetTemplate || ""),
    policy: context.policy,
  });

  const privacy = buildPrivacyMatrix({
    source,
    intentAmount: Number(context.intentAmount || 0),
    recipient: String(context.recipient || ""),
    stealthMode: Boolean(context.stealthMode),
    maxFee: metrics.declaredFee,
  });

  const riskScore = calculateRiskScore(findings);
  return {
    metrics,
    findings,
    privacy,
    riskScore,
    verdict: resolveVerdict(riskScore),
  };
}

function computeFeeMetrics(input) {
  const payFeeMatches = input.source.match(/\.pay_fee(?:_confidential)?\s*\(/g) || [];
  const batchMatch = input.source.match(/take_confidential_batch\s*\(\s*(\d+)/);
  const commitmentCount = batchMatch ? Number(batchMatch[1]) : input.stealthMode ? 2 : 0;
  const hasClaimBurn = input.source.includes("claim_burn");

  const instructionCost = input.lines.length * PER_INSTRUCTION_WEIGHT;
  const confidentialCost = commitmentCount * CONFIDENTIAL_PROOF_WEIGHT;
  const burnCost = hasClaimBurn ? BURN_CLAIM_WEIGHT : 0;
  const estimatedRequiredFee = BASE_TX_WEIGHT + instructionCost + confidentialCost + burnCost;

  return {
    instructionCount: input.lines.length,
    payFeeCallCount: payFeeMatches.length,
    commitmentCount,
    hasClaimBurn,
    declaredFee: input.maxFee,
    estimatedRequiredFee,
    feeHeadroom: input.maxFee - estimatedRequiredFee,
  };
}

function collectFindings(input) {
  const list = [];
  appendFeeFindings(list, input.metrics);
  appendTemplateFindings(list, input.targetTemplate);
  appendPolicyFindings(list, input);
  appendPrivacyFindings(list, input.source);

  if (list.length === 0) {
    list.push({
      severity: "PASS",
      code: "OG-000",
      title: "All Pre-Flight Guard Invariants Satisfied",
      detail: "Fee intent covers confidential range proofs, template is verified on Ootle Mainnet, and amount stays within immediate release bounds.",
    });
  }
  return list;
}

function appendFeeFindings(list, metrics) {
  if (metrics.payFeeCallCount === 0) {
    list.push({
      severity: "CRITICAL",
      code: "OG-101",
      title: "Missing Fee-Intent Instruction",
      detail: "Tari Ootle transactions must lock a fee intent before executing main instructions or validator mempool ingress will reject the payload.",
    });
  }
  if (metrics.payFeeCallCount > 1) {
    list.push({
      severity: "HIGH",
      code: "OG-102",
      title: "Duplicate pay_fee Instruction Detected",
      detail: `Manifest invokes pay_fee ${metrics.payFeeCallCount} times, which over-locks fee pool substates and risks fee-intent exhaustion panics.`,
    });
  }
  if (metrics.feeHeadroom < 0) {
    list.push({
      severity: "CRITICAL",
      code: "OG-103",
      title: "Fee-Intent Exhaustion Trap (Under-Metered Max Fee)",
      detail: `Declared max_fee (${metrics.declaredFee} uTARI) is below required execution weight (${metrics.estimatedRequiredFee} uTARI). Transaction will abort after charging the fee intent.`,
    });
  }
}

function appendTemplateFindings(list, targetTemplate) {
  const known = VERIFIED_MAINNET_TEMPLATES.some((item) => item.address === targetTemplate);
  if (!known) {
    list.push({
      severity: "CRITICAL",
      code: "OG-201",
      title: "Unverified Target WASM Template Address",
      detail: `Template ${targetTemplate.slice(0, 28)}... is not in the OotleGuard allowlist or verified Mainnet template registry.`,
    });
  }
}

function appendPolicyFindings(list, input) {
  const policy = input.policy || { singleTxLimit: 10000, epochSpendCap: 25000 };
  if (input.intentAmount > policy.singleTxLimit * 2) {
    list.push({
      severity: "CRITICAL",
      code: "OG-301",
      title: "Circuit-Breaker Anomaly Threshold Exceeded (>2x Single-Tx Limit)",
      detail: `Outbound amount (${input.intentAmount} TARI) exceeds 2x single_tx_limit (${policy.singleTxLimit * 2} TARI). OotleGuard will auto-freeze the vault substate.`,
    });
    return;
  }
  if (input.intentAmount > policy.singleTxLimit) {
    list.push({
      severity: "MEDIUM",
      code: "OG-302",
      title: "High-Value Transfer Enters +5 Epoch Time-Lock Queue",
      detail: `Amount (${input.intentAmount} TARI) exceeds immediate limit (${policy.singleTxLimit} TARI) and will be held in time-lock for guardian review.`,
    });
  }
}

function appendPrivacyFindings(list, source) {
  if (source.includes("withdraw_revealed") || source.includes("deposit_with_memo")) {
    list.push({
      severity: "MEDIUM",
      code: "OG-401",
      title: "Plaintext Amount & Memo Exposed to Public Indexers",
      detail: "Revealed bucket transfers and plaintext memos publish exact TARI amounts on explorer.tari.mw. Prefer withdraw_confidential + stealth commitments.",
    });
  }
  if (source.includes("claim_burn")) {
    list.push({
      severity: "LOW",
      code: "OG-402",
      title: "L1-to-L2 Burn Claim Address Correlation",
      detail: "Claiming an L1 burn and spending immediately in the same manifest links the L1 burn proof to the recipient component substate.",
    });
  }
}

function buildPrivacyMatrix(input) {
  const isStealth = input.stealthMode && !input.source.includes("withdraw_revealed");
  const hasMemo = input.source.includes("deposit_with_memo");
  return [
    {
      field: "Transfer Amount",
      walletView: `${input.intentAmount.toLocaleString("en-US")} TARI`,
      chainView: isStealth ? "Pedersen Commitment (0x08a4...f91c) [SHIELDED]" : `${input.intentAmount.toLocaleString("en-US")} TARI [PUBLIC REVEALED]`,
      shielded: isStealth,
    },
    {
      field: "Recipient Substate",
      walletView: input.recipient,
      chainView: isStealth ? "One-Time Stealth UTXO Tag (otl_stealth_8f2a...)" : `${input.recipient} [PUBLIC]`,
      shielded: isStealth,
    },
    {
      field: "Transaction Fee Paid",
      walletView: `${input.maxFee} uTARI`,
      chainView: `${input.maxFee} uTARI [PUBLIC VALIDATOR FEE]`,
      shielded: false,
    },
    {
      field: "Payment Memo / Call Args",
      walletView: hasMemo ? '"payroll_november_invoice_442"' : "Encrypted / None",
      chainView: hasMemo ? '"payroll_november_invoice_442" [PUBLIC CBOR]' : "32-byte Blake2b Hash [SHIELDED]",
      shielded: !hasMemo,
    },
  ];
}

function calculateRiskScore(findings) {
  const weights = { CRITICAL: 45, HIGH: 30, MEDIUM: 15, LOW: 8, PASS: 0 };
  const raw = findings.reduce((acc, item) => acc + (weights[item.severity] || 0), 0);
  return Math.min(100, raw);
}

function resolveVerdict(score) {
  if (score >= 45) {
    return { status: "BLOCKED", label: "PRE-FLIGHT BLOCKED · CIRCUIT BREAKER / FEE HAZARD" };
  }
  if (score >= 15) {
    return { status: "TIMELOCK", label: "GUARDED · TIME-LOCK QUEUE OR PRIVACY WARNING" };
  }
  return { status: "APPROVED", label: "CLEARED FOR OOTLE MAINNET SETTLEMENT" };
}

/**
 * Generates a deterministic SHA-256 cryptographic receipt over the manifest and pre-flight verdict.
 */
export async function buildAuditReceipt(payload) {
  const canonical = JSON.stringify({
    network: payload.network,
    epoch: payload.epoch,
    verdict: payload.verdict,
    riskScore: payload.riskScore,
    declaredFee: payload.declaredFee,
    estimatedRequiredFee: payload.estimatedRequiredFee,
    intentAmount: payload.intentAmount,
    targetTemplate: payload.targetTemplate,
  });

  const encoded = new TextEncoder().encode(canonical);
  const digestBuffer = await crypto.subtle.digest("SHA-256", encoded);
  const digestHex = Array.from(new Uint8Array(digestBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  return {
    receiptHash: `og_receipt_${digestHex}`,
    canonicalJson: canonical,
    timestampUtc: new Date().toISOString(),
  };
}
