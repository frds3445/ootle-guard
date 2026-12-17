// Automated mathematical, ABI-auditing, and state-machine test suite verifying
// the OotleGuard Pre-Flight Firewall, Privacy Exposure Matrix, Live WASM ABI
// Analyzer, SHA-256 Receipt Generator, and Circuit-Breaker Treasury Vault Simulator.

import assert from "node:assert/strict";
import { analyzeManifest, buildAuditReceipt } from "../src/engine/analyzer.js";
import {
  buildOotleTransactionPayload,
  decodeBase64CborSubstate,
  encodeCborString,
  encodeCborUint,
} from "../src/engine/cbor_codec.js";
import {
  auditTemplateAbiFunctions,
  fetchLiveTemplateAbi,
} from "../src/engine/indexer_live.js";
import { MANIFEST_SCENARIOS } from "../src/engine/presets.js";
import { OotleGuardSimulator } from "../src/engine/simulator.js";

async function runTestSuite() {
  verifySafeStealthScenario();
  verifyFeeExhaustTrapScenario();
  await verifyLiveTemplateAbiAuditor();
  await verifyVaultTimelockAndCircuitBreaker();
  console.log("ALL_OOTLE_GUARD_V2_TESTS_PASSED");
}

function verifySafeStealthScenario() {
  const sc = MANIFEST_SCENARIOS.safe_stealth;
  const result = analyzeManifest({
    manifestCode: sc.manifestCode,
    intentAmount: sc.intentAmount,
    maxFee: sc.maxFee,
    recipient: sc.recipient,
    targetTemplate: sc.targetTemplate,
    stealthMode: sc.stealthMode,
  });

  assert.equal(result.verdict.status, "APPROVED");
  assert.equal(result.riskScore, 0);
  assert.ok(result.metrics.feeHeadroom > 0);
  assert.equal(result.privacy[0].shielded, true);
}

function verifyFeeExhaustTrapScenario() {
  const sc = MANIFEST_SCENARIOS.fee_exhaust_trap;
  const result = analyzeManifest({
    manifestCode: sc.manifestCode,
    intentAmount: sc.intentAmount,
    maxFee: sc.maxFee,
    recipient: sc.recipient,
    targetTemplate: sc.targetTemplate,
    stealthMode: sc.stealthMode,
  });

  assert.equal(result.verdict.status, "BLOCKED");
  assert.ok(result.metrics.feeHeadroom < 0);
  assert.ok(result.findings.some((f) => f.code === "OG-102"));
  assert.ok(result.findings.some((f) => f.code === "OG-103"));
}

async function verifyLiveTemplateAbiAuditor() {
  const sampleFunctions = [
    {
      name: "open_desk",
      kind: "Function",
      arguments: [{ name: "payout", arg_type: { Other: { name: "ComponentAddress" } } }],
      output: { Other: { name: "Component<SignalDesk>" } },
    },
    {
      name: "withdraw",
      kind: { Method: "RefMut" },
      arguments: [{ name: "amount", arg_type: "U64" }],
      output: { Other: { name: "Bucket" } },
    },
    {
      name: "call_count",
      kind: { Method: "Ref" },
      arguments: [],
      output: "U64",
    },
  ];

  const audit = auditTemplateAbiFunctions(sampleFunctions);
  assert.equal(audit.totalFunctions, 3);
  assert.equal(audit.constructorCount, 1);
  assert.equal(audit.mutatingCount, 1);
  assert.equal(audit.readOnlyCount, 1);
  assert.equal(audit.fundMovingCount, 2);

  // Verify real RFC 8949 CBOR substate AST decoder against live Esmeralda SignalDesk CBOR header
  const liveCborPrefix =
    "ggCBgoVYIKiLy1aWgTEACdnjNnLQPIKZhXIRrQ/1ZIdSvOS828MlggCAgrgdbmJhZGdlX3Jlc291cmNlggCAY2Jpb4IAgGNidXmCAIBqY2FsbF9jb3VudIIAgGpjb21taXRtZW50ggCAZ2RlbGl2ZXI=";
  const decoded = decodeBase64CborSubstate(liveCborPrefix);
  assert.equal(decoded.ok, true);
  assert.ok(decoded.fieldSymbols.includes("badge_resource"));
  assert.ok(decoded.fieldSymbols.includes("call_count"));

  const txEnvelope = buildOotleTransactionPayload({
    network: "mainnet",
    maxFee: 1350,
    intentAmount: 6000,
    recipient: "otl_main_1alice",
    targetTemplate: "template_65d9bbc9",
    stealthMode: true,
  });
  assert.equal(txEnvelope.fee_instructions[0].CallMethod.args[0].Literal, encodeCborUint(1350));

  // Verify RFC 8949 major-type-3 string encoding above 255 bytes uses 2-byte length header 0x79
  const longPayload = "t".repeat(300);
  const encodedLong = encodeCborString(longPayload);
  assert.ok(encodedLong.startsWith("79012c"));

  // Verify live indexer helper rejects path-traversal and non-template identifiers before fetching
  const rejected = await fetchLiveTemplateAbi("mainnet", "../etc/passwd");
  assert.equal(rejected.ok, false);
}

async function verifyVaultTimelockAndCircuitBreaker() {
  const sim = new OotleGuardSimulator({ currentEpoch: 39788, initialBalance: 100000 });

  const immediate = sim.evaluateTransfer({
    amount: 6000,
    recipient: MANIFEST_SCENARIOS.safe_stealth.recipient,
    targetTemplate: MANIFEST_SCENARIOS.safe_stealth.targetTemplate,
    stealthMode: true,
  });
  assert.equal(immediate.status, "IMMEDIATE_RELEASE");
  assert.equal(immediate.snapshot.vaultBalance, 94000);

  const queued = sim.evaluateTransfer({
    amount: 15000,
    recipient: MANIFEST_SCENARIOS.timelock_high_value.recipient,
    targetTemplate: MANIFEST_SCENARIOS.timelock_high_value.targetTemplate,
    stealthMode: true,
  });
  assert.equal(queued.status, "QUEUED_FOR_TIMELOCK");
  assert.equal(queued.snapshot.reservedBalance, 15000);

  const premature = sim.finalizeTicket(queued.ticket.id);
  assert.equal(premature.status, "REJECTED");

  sim.advanceEpochs(5);
  const matured = sim.finalizeTicket(queued.ticket.id);
  assert.equal(matured.status, "FINALIZED");
  assert.equal(matured.snapshot.reservedBalance, 0);

  const tripped = sim.evaluateTransfer({
    amount: 25000,
    recipient: MANIFEST_SCENARIOS.circuit_breaker_drain.recipient,
    targetTemplate: MANIFEST_SCENARIOS.circuit_breaker_drain.targetTemplate,
    stealthMode: false,
  });
  assert.equal(tripped.status, "CIRCUIT_BREAKER_TRIPPED");
  assert.equal(tripped.snapshot.frozen, true);

  const receipt = await buildAuditReceipt({
    network: "mainnet",
    epoch: 39793,
    verdict: "BLOCKED",
    riskScore: 90,
    declaredFee: 1200,
    estimatedRequiredFee: 1040,
    intentAmount: 25000,
    targetTemplate: MANIFEST_SCENARIOS.circuit_breaker_drain.targetTemplate,
  });
  assert.ok(receipt.receiptHash.startsWith("og_receipt_"));
}

runTestSuite();
