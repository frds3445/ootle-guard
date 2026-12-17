// Frontend controller orchestrating the OotleGuard Workbench, chiaroscuro 3D canvases,
// live Mainnet WASM V2 ABI Inspector, and Treasury Vault Simulator.

import { analyzeManifest, buildAuditReceipt } from "../engine/analyzer.js";
import { buildOotleTransactionPayload } from "../engine/cbor_codec.js";
import {
  fetchLiveEpochStats,
  fetchLiveSubstate,
  fetchLiveTemplateAbi,
} from "../engine/indexer_live.js";
import {
  MANIFEST_SCENARIOS,
  NETWORK_PROFILES,
  VERIFIED_MAINNET_TEMPLATES,
} from "../engine/presets.js";
import { OotleGuardSimulator } from "../engine/simulator.js";
import { initAllVisualEngines } from "./visuals_3d.js";

const HARDWARE_PROFILES = {
  windows: {
    os: "Windows 11 64-bit (22H2+)",
    cpu: "8-Core Zen 3 / Core i7 AVX2",
    gpu: "6 GB+ VRAM (Vulkan / CUDA)",
    ram: "16 GB DDR4 / DDR5",
    disk: "100 GB NVMe SSD",
    net: "20 Mbps Down / 5 Mbps Up",
  },
  macos: {
    os: "macOS 14 Sonoma / 15 Sequoia",
    cpu: "Apple M1 Pro / M2 / M3 / M4",
    gpu: "Unified Metal 3 (16-Core+)",
    ram: "16 GB Unified Memory",
    disk: "100 GB APFS NVMe SSD",
    net: "20 Mbps Down / 5 Mbps Up",
  },
  validator: {
    os: "Ubuntu 24.04 LTS / Debian 12",
    cpu: "16-Core EPYC / Ryzen 9 AVX-512",
    gpu: "Headless / Optional CUDA Prover",
    ram: "32 GB ECC DDR5",
    disk: "500 GB NVMe Gen4 (RocksDB)",
    net: "100 Mbps Symmetric / Low Jitter",
  },
};

const SEVERITY_DOT_MAP = {
  PASS: "dot-emerald",
  LOW: "dot-amber",
  MEDIUM: "dot-amber",
  HIGH: "dot-crimson",
  CRITICAL: "dot-crimson",
};

const VERDICT_DOT_MAP = {
  APPROVED: "dot-emerald",
  TIMELOCK: "dot-amber",
  BLOCKED: "dot-crimson",
};

const appState = {
  activeNetwork: "mainnet",
  activeTab: "firewall",
  activeScenarioId: "safe_stealth",
  simulator: new OotleGuardSimulator({ network: "mainnet", currentEpoch: 39788 }),
  forgeController: null,
  solveSecondsRemaining: 353,
  lastAnalysis: null,
  lastReceipt: null,
};

export function initOotleGuardApp() {
  appState.forgeController = initAllVisualEngines();
  populateTemplateSelector();
  bindWorkbenchTabs();
  bindScenarioButtons();
  bindNetworkControls();
  bindVaultActions();
  bindLiveInspectorActions();
  bindHardwareConsole();
  bindReceiptActions();
  startBlockSolveCountdown();
  loadScenario("safe_stealth");
  refreshLiveNetworkTelemetry();
  inspectLiveMainnetTemplate(VERIFIED_MAINNET_TEMPLATES[0].address);
}

function populateTemplateSelector() {
  const select = document.getElementById("input-template");
  if (!select) return;
  const options = VERIFIED_MAINNET_TEMPLATES.map(
    (tpl) => `<option value="${escapeHtml(tpl.address)}">${escapeHtml(tpl.name)} (${escapeHtml(shortHash(tpl.address))})</option>`
  );
  options.push(
    `<option value="template_deafbeef000000000000000000000000000000000000000000000000unverified">Unverified External WASM (template_deafbeef...)</option>`
  );
  select.innerHTML = options.join("");
}

const WORKBENCH_TABS = ["firewall", "vault", "inspector", "wallet"];
const FORM_CONTROL_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

function handleWorkbenchKey(ev) {
  const tag = ev.target?.tagName || "";
  if (FORM_CONTROL_TAGS.has(tag)) return;
  const idx = Number.parseInt(ev.key, 10) - 1;
  const targetTab = WORKBENCH_TABS[idx];
  if (targetTab) switchWorkbenchTab(targetTab);
}

function bindWorkbenchTabs() {
  document.querySelectorAll("[data-wb-tab]").forEach((btn) => {
    btn.addEventListener("click", () => switchWorkbenchTab(btn.getAttribute("data-wb-tab")));
  });
  document.getElementById("btn-hero-abi")?.addEventListener("click", () => {
    switchWorkbenchTab("inspector");
    document.getElementById("ootleguard-workbench")?.scrollIntoView({ behavior: "smooth" });
  });
  window.addEventListener("keydown", handleWorkbenchKey);
}

function switchWorkbenchTab(tabId) {
  appState.activeTab = tabId;
  document.querySelectorAll("[data-wb-tab]").forEach((btn) => {
    btn.classList.toggle("active", btn.getAttribute("data-wb-tab") === tabId);
  });
  document.querySelectorAll(".tab-pane").forEach((pane) => {
    pane.classList.toggle("active", pane.id === `tab-${tabId}`);
  });
}

function bindScenarioButtons() {
  document.querySelectorAll("[data-scenario]").forEach((btn) => {
    btn.addEventListener("click", () => {
      appState.forgeController?.triggerPulse();
      loadScenario(btn.getAttribute("data-scenario"));
    });
  });
  document.getElementById("btn-analyze")?.addEventListener("click", () => runFullEvaluation());
}

function bindNetworkControls() {
  document.querySelectorAll("[data-network]").forEach((btn) => {
    btn.addEventListener("click", () => switchNetwork(btn.getAttribute("data-network")));
  });
  document.getElementById("btn-connect-sapient")?.addEventListener("click", () => connectSapientWallet());
}

function bindVaultActions() {
  document.getElementById("btn-execute-vault")?.addEventListener("click", () => executeIntentOnVault());
  document.getElementById("btn-advance-epoch")?.addEventListener("click", () => {
    appState.forgeController?.triggerPulse();
    appState.simulator.advanceEpochs(5);
    renderVaultState();
    runFullEvaluation();
  });
  document.getElementById("btn-toggle-freeze")?.addEventListener("click", () => {
    const snap = appState.simulator.getStateSnapshot();
    appState.simulator.setFreezeState(!snap.frozen, "owner+guardian");
    renderVaultState();
  });
  document.getElementById("btn-reset-vault")?.addEventListener("click", () => {
    const profile = NETWORK_PROFILES[appState.activeNetwork];
    appState.simulator.reset({ network: profile.id, currentEpoch: profile.defaultEpoch });
    renderVaultState();
  });
}

function bindLiveInspectorActions() {
  document.querySelectorAll("[data-live-template]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const addr = btn.getAttribute("data-live-template");
      setElementValue("input-live-template", addr);
      inspectLiveMainnetTemplate(addr);
    });
  });
  document.getElementById("btn-fetch-abi")?.addEventListener("click", () => {
    inspectLiveMainnetTemplate(getElementValue("input-live-template"));
  });
  document.getElementById("btn-fetch-substate")?.addEventListener("click", () => {
    inspectLiveSubstateCbor(getElementValue("input-live-substate"));
  });
}

function bindHardwareConsole() {
  document.querySelectorAll("[data-hw-os]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.getAttribute("data-hw-os");
      const spec = HARDWARE_PROFILES[key];
      if (!spec) return;
      document.querySelectorAll("[data-hw-os]").forEach((b) => {
        b.classList.toggle("active", b.getAttribute("data-hw-os") === key);
      });
      setText("hw-os-val", spec.os);
      setText("hw-cpu-val", spec.cpu);
      setText("hw-gpu-val", spec.gpu);
      setText("hw-ram-val", spec.ram);
      setText("hw-disk-val", spec.disk);
      setText("hw-net-val", spec.net);
    });
  });
}

function startBlockSolveCountdown() {
  setInterval(() => {
    appState.solveSecondsRemaining = appState.solveSecondsRemaining > 1 ? appState.solveSecondsRemaining - 1 : 353;
    const mins = String(Math.floor(appState.solveSecondsRemaining / 60)).padStart(2, "0");
    const secs = String(appState.solveSecondsRemaining % 60).padStart(2, "0");
    setText("block-solve-timer", `${mins}:${secs}`);
  }, 1000);
}

function bindReceiptActions() {
  document.getElementById("btn-copy-receipt")?.addEventListener("click", () => {
    if (!appState.lastReceipt) return;
    navigator.clipboard?.writeText(
      `${appState.lastReceipt.receiptHash}\n${appState.lastReceipt.canonicalJson}`
    );
    setText("copy-feedback", "Receipt attestation copied to clipboard.");
  });
}

function switchNetwork(networkId) {
  const profile = NETWORK_PROFILES[networkId];
  appState.activeNetwork = profile.id;
  document.querySelectorAll("[data-network]").forEach((btn) => {
    btn.classList.toggle("active", btn.getAttribute("data-network") === profile.id);
  });
  appState.simulator.reset({ network: profile.id, currentEpoch: profile.defaultEpoch });
  renderVaultState();
  runFullEvaluation();
  refreshLiveNetworkTelemetry();
}

function loadScenario(scenarioId) {
  const scenario = MANIFEST_SCENARIOS[scenarioId];
  appState.activeScenarioId = scenario.id;
  document.querySelectorAll("[data-scenario]").forEach((btn) => {
    btn.classList.toggle("active", btn.getAttribute("data-scenario") === scenario.id);
  });

  setElementValue("input-manifest", scenario.manifestCode);
  setElementValue("input-amount", scenario.intentAmount);
  setElementValue("input-fee", scenario.maxFee);
  setElementValue("input-recipient", scenario.recipient);
  setElementValue("input-template", scenario.targetTemplate);

  const stealthToggle = document.getElementById("input-stealth");
  if (stealthToggle) stealthToggle.checked = scenario.stealthMode;

  runFullEvaluation();
  renderVaultState();
}

async function runFullEvaluation() {
  const context = readFormContext();
  const analysis = analyzeManifest(context);
  appState.lastAnalysis = analysis;

  renderVerdictSidebar(analysis);
  renderFeeTelemetry(analysis.metrics);
  renderFindingsList(analysis.findings);
  renderPrivacyMatrix(analysis.privacy);
  setText(
    "wallet-cbor-envelope",
    JSON.stringify(
      buildOotleTransactionPayload({ ...context, network: appState.activeNetwork }),
      null,
      2
    )
  );

  const snap = appState.simulator.getStateSnapshot();
  const receipt = await buildAuditReceipt({
    network: appState.activeNetwork,
    epoch: snap.currentEpoch,
    verdict: analysis.verdict.status,
    riskScore: analysis.riskScore,
    declaredFee: analysis.metrics.declaredFee,
    estimatedRequiredFee: analysis.metrics.estimatedRequiredFee,
    intentAmount: context.intentAmount,
    targetTemplate: context.targetTemplate,
  });
  appState.lastReceipt = receipt;
  renderAuditReceipt(receipt);
}

function readFormContext() {
  const snap = appState.simulator.getStateSnapshot();
  return {
    manifestCode: getElementValue("input-manifest"),
    intentAmount: Number(getElementValue("input-amount")),
    maxFee: Number(getElementValue("input-fee")),
    recipient: getElementValue("input-recipient"),
    targetTemplate: getElementValue("input-template"),
    stealthMode: Boolean(document.getElementById("input-stealth")?.checked),
    policy: snap.policy,
  };
}

function executeIntentOnVault() {
  appState.forgeController?.triggerPulse();
  const context = readFormContext();
  appState.simulator.evaluateTransfer({
    amount: context.intentAmount,
    recipient: context.recipient,
    targetTemplate: context.targetTemplate,
    stealthMode: context.stealthMode,
  });
  renderVaultState();
  runFullEvaluation();
  switchWorkbenchTab("vault");
}

async function refreshLiveNetworkTelemetry() {
  const stats = await fetchLiveEpochStats(appState.activeNetwork);
  setText(
    "live-indexer-badge",
    `597 active nodes | Block #${stats.currentBlockHeight.toLocaleString("en-US")}`
  );
  setText("live-epoch-stat", `Epoch #${stats.currentEpoch.toLocaleString("en-US")}`);
  setText("live-height-stat", `Block #${stats.currentBlockHeight.toLocaleString("en-US")}`);
  setText("live-hash-stat", `${String(stats.currentBlockHash).slice(0, 16)}...`);
}

async function inspectLiveMainnetTemplate(templateAddr) {
  setText("abi-inspector-status", "Querying live Tari Ootle Indexer /templates/...");
  const report = await fetchLiveTemplateAbi("mainnet", templateAddr);
  if (!report.ok) {
    setText("abi-inspector-status", report.error);
    return;
  }
  renderLiveAbiReport(report);
}

function renderLiveAbiReport(report) {
  setText(
    "abi-inspector-status",
    `Live Mainnet ABI: ${report.templateName} (${report.audit.totalFunctions} fns | ${report.audit.mutatingCount} &mut self | ${report.audit.readOnlyCount} &self | ${report.audit.fundMovingCount} fund-moving)`
  );
  const tbody = document.getElementById("abi-functions-tbody");
  if (!tbody) return;
  tbody.innerHTML = report.audit.analyzed.slice(0, 14).map(formatAbiRowHtml).join("");
}

function formatAbiRowHtml(fn) {
  const mutDot = fn.isMutating ? "dot-amber" : "dot-emerald";
  const fundDot = fn.touchesFunds ? "dot-crimson" : "dot-emerald";
  const fundLabel = fn.touchesFunds ? "Moves Funds / Bucket" : "State / View";
  return `
    <tr>
      <td class="mono"><strong>${escapeHtml(fn.name)}</strong></td>
      <td><span class="tech-indicator"><span class="dot-6 ${mutDot}"></span>${escapeHtml(fn.kindLabel)}</span></td>
      <td class="mono small-muted">${escapeHtml(fn.argsFormatted.join(", "))}</td>
      <td class="mono">${escapeHtml(fn.returnFormatted)}</td>
      <td><span class="tech-indicator"><span class="dot-6 ${fundDot}"></span>${fundLabel}</span></td>
    </tr>`;
}

async function inspectLiveSubstateCbor(substateAddr) {
  setText("substate-inspector-output", "Querying Esmeralda / Mainnet Indexer /substates/...");
  const res = await fetchLiveSubstate("esmeralda", substateAddr);
  if (!res.ok) {
    setText("substate-inspector-output", res.error);
    return;
  }
  setText(
    "substate-inspector-output",
    `Substate v${res.version} (${res.byteLength} CBOR bytes) @ ${res.indexerUrl} | Tagged Addresses: [${res.taggedAddresses.join(", ")}] | AST Fields: [${res.decodedTokens.join(", ")}]`
  );
}

function renderVerdictSidebar(analysis) {
  const dotEl = document.getElementById("verdict-dot");
  if (dotEl) {
    dotEl.className = `dot-6 ${VERDICT_DOT_MAP[analysis.verdict.status] || "dot-emerald"}`;
  }
  setText("verdict-title", analysis.verdict.status);
  setText("verdict-score", `Risk ${analysis.riskScore} / 100`);
}

function renderFeeTelemetry(metrics) {
  setText("metric-declared-fee", `${metrics.declaredFee.toLocaleString("en-US")} uTARI`);
  setText("metric-required-fee", `${metrics.estimatedRequiredFee.toLocaleString("en-US")} uTARI`);
  const headroomEl = document.getElementById("metric-headroom");
  if (!headroomEl) return;
  const sign = metrics.feeHeadroom >= 0 ? "+" : "";
  headroomEl.textContent = `${sign}${metrics.feeHeadroom.toLocaleString("en-US")} uTARI`;
  headroomEl.className = metrics.feeHeadroom >= 0 ? "metric-figure text-safe" : "metric-figure text-danger";
}

function renderFindingsList(findings) {
  const container = document.getElementById("findings-list");
  if (!container) return;
  container.innerHTML = findings
    .map((item) => {
      const dotClass = SEVERITY_DOT_MAP[item.severity] || "dot-emerald";
      return `
      <div class="finding-row">
        <div class="finding-head">
          <span class="tech-indicator"><span class="dot-6 ${dotClass}"></span>${escapeHtml(item.severity)} | ${escapeHtml(item.code)}</span>
          <strong>${escapeHtml(item.title)}</strong>
        </div>
        <p class="small-muted">${escapeHtml(item.detail)}</p>
      </div>`;
    })
    .join("");
}

function renderPrivacyMatrix(rows) {
  const listEl = document.getElementById("privacy-split-list");
  if (!listEl) return;
  listEl.innerHTML = rows.map(formatPrivacyRowHtml).join("");
}

function formatPrivacyRowHtml(row) {
  const dotClass = row.shielded ? "dot-emerald" : "dot-amber";
  const statusLabel = row.shielded ? "Shielded (ZK / Stealth)" : "Public On-Chain";
  return `
    <div class="privacy-cell">
      <div class="privacy-cell-head">
        <strong>${escapeHtml(row.field)}</strong>
        <span class="tech-indicator"><span class="dot-6 ${dotClass}"></span>${statusLabel}</span>
      </div>
      <div class="privacy-compare">
        <div>
          <span class="small-muted">Wallet View</span>
          <div>${escapeHtml(shortHash(row.walletView))}</div>
        </div>
        <div>
          <span class="small-muted">Indexer View</span>
          <div class="${row.shielded ? "text-safe" : "text-danger"}">${escapeHtml(shortHash(row.chainView))}</div>
        </div>
      </div>
    </div>`;
}

function renderVaultState() {
  const snap = appState.simulator.getStateSnapshot();
  const usageText = `${snap.epochSpent.toLocaleString("en-US")} / ${snap.policy.epochSpendCap.toLocaleString("en-US")} TARI`;
  const balanceText = `${snap.vaultBalance.toLocaleString("en-US")} TARI`;

  setText("vault-epoch", `Epoch #${snap.currentEpoch.toLocaleString("en-US")}`);
  setText("vault-balance", balanceText);
  setText("vault-reserved", `${snap.reservedBalance.toLocaleString("en-US")} TARI`);
  setText("vault-epoch-usage", usageText);
  setText("sidebar-vault-balance", balanceText);
  setText("sidebar-vault-quota", usageText);

  const barEl = document.getElementById("vault-epoch-bar");
  if (barEl) {
    const pct = Math.min(100, Math.round((snap.epochSpent / snap.policy.epochSpendCap) * 100));
    barEl.style.width = `${pct}%`;
  }

  updateVaultFreezeIndicators(snap.frozen);
  renderTimelockQueue(snap);
  renderEventLog(snap.eventLog);
}

function updateVaultFreezeIndicators(frozen) {
  const dotClass = frozen ? "dot-6 dot-crimson" : "dot-6 dot-emerald";
  const headerDot = document.getElementById("wb-guard-dot");
  if (headerDot) headerDot.className = dotClass;
  setText("wb-guard-text", frozen ? "Circuit-Breaker Tripped" : "Circuit-Breaker Armed");

  const sideDot = document.getElementById("sidebar-vault-dot");
  if (sideDot) sideDot.className = dotClass;
  setText("sidebar-vault-label", frozen ? "Frozen" : "Operational");
}

function renderTimelockQueue(snap) {
  const container = document.getElementById("timelock-queue");
  if (!container) return;
  if (snap.queue.length === 0) {
    container.innerHTML = `<div class="small-muted mono">No high-value withdrawals currently queued in time-lock.</div>`;
    return;
  }
  container.innerHTML = snap.queue.map((ticket) => formatTicketHtml(ticket, snap)).join("");
  bindTicketActionButtons();
}

function formatTicketHtml(ticket, snap) {
  const isQueued = ticket.status === "QUEUED";
  const isMatured = snap.currentEpoch >= ticket.executableAtEpoch;
  const safeId = escapeHtml(ticket.id);
  const finalizeBtn = isQueued && isMatured ? `<button class="btn-xs" data-finalize="${safeId}">Finalize Release</button>` : "";
  const cancelBtn = isQueued ? `<button class="btn-xs" data-cancel="${safeId}">Guardian Clawback</button>` : "";
  return `
    <div class="ticket-row">
      <div>
        <strong>Ticket #${safeId} | ${ticket.amount.toLocaleString("en-US")} TARI</strong>
        <div class="mono small-muted">To: ${escapeHtml(shortHash(ticket.recipient))} | Unlocks @ Epoch #${escapeHtml(ticket.executableAtEpoch)}</div>
      </div>
      <div style="display: flex; align-items: center; gap: 0.45rem;">
        <span class="tech-indicator"><span class="dot-6 ${isQueued ? "dot-amber" : "dot-emerald"}"></span>${escapeHtml(ticket.status)}</span>
        ${finalizeBtn}
        ${cancelBtn}
      </div>
    </div>`;
}

function bindTicketActionButtons() {
  document.querySelectorAll("[data-finalize]").forEach((btn) => {
    btn.addEventListener("click", () => {
      appState.simulator.finalizeTicket(btn.getAttribute("data-finalize"));
      renderVaultState();
    });
  });
  document.querySelectorAll("[data-cancel]").forEach((btn) => {
    btn.addEventListener("click", () => {
      appState.simulator.cancelTicket(btn.getAttribute("data-cancel"));
      renderVaultState();
    });
  });
}

function renderEventLog(events) {
  const container = document.getElementById("vault-event-log");
  if (!container) return;
  container.innerHTML = events
    .map(
      (ev) => `
      <div class="log-entry">
        <span class="log-meta">[Epoch #${escapeHtml(ev.epoch)} | ${escapeHtml(ev.type)}]</span>
        <span>${escapeHtml(ev.summary)}</span>
      </div>`
    )
    .join("");
}

function renderAuditReceipt(receipt) {
  setText("receipt-hash", receipt.receiptHash);
  setText("receipt-json", receipt.canonicalJson);
}

async function connectSapientWallet() {
  if (typeof window !== "undefined" && window.tari) {
    try {
      const account = await window.tari.getAccount?.();
      setText("sapient-status", `Sapient Connected (${account?.address?.slice(0, 16)})`);
      setText("wallet-provider-stat", "Sapient Connected");
      return;
    } catch (_err) {
      // Extension locked
    }
  }
  setText("sapient-status", "Walletless Simulation Active | Sapient window.tari ready");
}

function shortHash(text) {
  const str = String(text);
  if (str.length > 42 && !str.includes(" ")) {
    return `${str.slice(0, 18)}...${str.slice(-10)}`;
  }
  return str;
}

function getElementValue(id) {
  return document.getElementById(id)?.value || "";
}

function setElementValue(id, value) {
  const el = document.getElementById(id);
  if (el) el.value = value;
}

function setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

if (typeof window !== "undefined") {
  window.addEventListener("DOMContentLoaded", () => initOotleGuardApp());
}
