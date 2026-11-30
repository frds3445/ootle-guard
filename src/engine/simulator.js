// Deterministic JavaScript execution mirror of the OotleGuard Rust smart contract
// template, paired with live Tari Ootle Indexer JSON-RPC and Sapient (window.tari)
// wallet detection so users can test with or without an installed L2 wallet.

import { VERIFIED_MAINNET_TEMPLATES } from "./presets.js";

export class OotleGuardSimulator {
  constructor(initialConfig = {}) {
    this.reset(initialConfig);
  }

  reset(config = {}) {
    this.network = config.network || "mainnet";
    this.currentEpoch = config.currentEpoch || 39142;
    this.ownerAddress = config.ownerAddress || "otl_main_1owner7f8e9a0b1c2d3e4f5a6b7c8d9e0f1a2b";
    this.guardianAddress = config.guardianAddress || "otl_main_1guard3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f";
    this.vaultBalance = config.initialBalance ?? 100000;
    this.reservedBalance = 0;
    this.epochSpent = 0;
    this.frozen = false;
    this.nextTicketId = 1;
    this.policy = {
      epochSpendCap: config.epochSpendCap ?? 25000,
      singleTxLimit: config.singleTxLimit ?? 10000,
      timelockEpochs: config.timelockEpochs ?? 5,
      autoFreezeOnAnomaly: true,
    };
    this.allowlistedTemplates = new Set(
      VERIFIED_MAINNET_TEMPLATES.map((item) => item.address)
    );
    this.queue = [];
    this.eventLog = [
      {
        epoch: this.currentEpoch,
        type: "GENESIS",
        summary: `Initialized OotleGuardVault component with ${this.vaultBalance.toLocaleString("en-US")} TARI (Epoch Cap: ${this.policy.epochSpendCap.toLocaleString("en-US")} TARI, Single-Tx Limit: ${this.policy.singleTxLimit.toLocaleString("en-US")} TARI).`,
      },
    ];
  }

  getStateSnapshot() {
    return {
      network: this.network,
      currentEpoch: this.currentEpoch,
      vaultBalance: this.vaultBalance,
      reservedBalance: this.reservedBalance,
      epochSpent: this.epochSpent,
      epochRemaining: Math.max(0, this.policy.epochSpendCap - this.epochSpent),
      frozen: this.frozen,
      policy: { ...this.policy },
      allowlistedCount: this.allowlistedTemplates.size,
      queue: this.queue.map((item) => ({ ...item })),
      eventLog: this.eventLog.slice(0, 12),
    };
  }

  advanceEpochs(stepCount = 1) {
    const delta = Math.max(1, Number(stepCount || 1));
    this.currentEpoch += delta;
    this.epochSpent = 0;
    this.recordEvent(
      "EPOCH_ROLL",
      `Advanced consensus by +${delta} epoch(s) to Epoch #${this.currentEpoch}. Per-epoch spend counter reset to 0 TARI.`
    );
    return this.getStateSnapshot();
  }

  setFreezeState(freeze, actorRole = "guardian") {
    this.frozen = Boolean(freeze);
    const actionLabel = this.frozen ? "FROZEN (Circuit Breaker Engaged)" : "UNFROZEN (Operations Resumed)";
    this.recordEvent(
      this.frozen ? "FREEZE" : "UNFREEZE",
      `Vault state set to ${actionLabel} by ${actorRole} authority.`
    );
    return this.getStateSnapshot();
  }

  evaluateTransfer(intent) {
    if (this.frozen) {
      return this.rejectTransfer("VaultFrozen: Circuit breaker is active. Owner must unfreeze before outflows.");
    }
    const amount = Number(intent.amount || 0);
    if (amount <= 0 || amount > this.vaultBalance) {
      return this.rejectTransfer("InvalidAmount: Transfer amount must be positive and within available vault balance.");
    }
    if (this.shouldTripCircuitBreaker(intent)) {
      this.frozen = true;
      this.recordEvent(
        "CIRCUIT_BREAKER",
        `CRITICAL: Outbound attempt of ${amount.toLocaleString("en-US")} TARI to ${intent.targetTemplate.slice(0, 22)}... tripped anomaly detector. Vault frozen!`
      );
      return { status: "CIRCUIT_BREAKER_TRIPPED", snapshot: this.getStateSnapshot() };
    }
    if (this.epochSpent + amount > this.policy.epochSpendCap) {
      return this.rejectTransfer(
        `EpochCapExceeded: Request (${amount.toLocaleString("en-US")} TARI) exceeds remaining epoch budget (${(this.policy.epochSpendCap - this.epochSpent).toLocaleString("en-US")} TARI).`
      );
    }
    if (amount > this.policy.singleTxLimit) {
      return this.enqueueTimelock(intent);
    }
    return this.executeImmediateRelease(intent);
  }

  shouldTripCircuitBreaker(intent) {
    const amount = Number(intent.amount || 0);
    const templateVerified = this.allowlistedTemplates.has(intent.targetTemplate);
    return !templateVerified || amount > this.policy.singleTxLimit * 2;
  }

  enqueueTimelock(intent) {
    const amount = Number(intent.amount);
    const ticket = {
      id: this.nextTicketId++,
      recipient: intent.recipient,
      amount,
      queuedAtEpoch: this.currentEpoch,
      executableAtEpoch: this.currentEpoch + this.policy.timelockEpochs,
      status: "QUEUED",
    };
    this.vaultBalance -= amount;
    this.reservedBalance += amount;
    this.epochSpent += amount;
    this.queue.unshift(ticket);
    this.recordEvent(
      "TIMELOCK_QUEUED",
      `Ticket #${ticket.id}: Reserved ${amount.toLocaleString("en-US")} TARI for ${intent.recipient.slice(0, 20)}... (Executable at Epoch #${ticket.executableAtEpoch}).`
    );
    return { status: "QUEUED_FOR_TIMELOCK", ticket, snapshot: this.getStateSnapshot() };
  }

  executeImmediateRelease(intent) {
    const amount = Number(intent.amount);
    this.vaultBalance -= amount;
    this.epochSpent += amount;
    const modeLabel = intent.stealthMode ? "Stealth Pedersen Commitment" : "Revealed Transfer";
    this.recordEvent(
      "IMMEDIATE_SETTLEMENT",
      `Released ${amount.toLocaleString("en-US")} TARI via ${modeLabel} to ${intent.recipient.slice(0, 20)}...`
    );
    return { status: "IMMEDIATE_RELEASE", snapshot: this.getStateSnapshot() };
  }

  finalizeTicket(ticketId) {
    if (this.frozen) {
      return this.rejectTransfer("VaultFrozen: Cannot finalize queued tickets while circuit breaker is active.");
    }
    const ticket = this.queue.find((item) => item.id === Number(ticketId));
    if (!ticket || ticket.status !== "QUEUED") {
      return this.rejectTransfer("TicketNotAvailable: Ticket not found or already resolved.");
    }
    if (this.currentEpoch < ticket.executableAtEpoch) {
      return this.rejectTransfer(
        `TimelockNotMatured: Ticket #${ticket.id} requires Epoch #${ticket.executableAtEpoch} (Current: #${this.currentEpoch}). Advance +${ticket.executableAtEpoch - this.currentEpoch} epochs.`
      );
    }
    ticket.status = "EXECUTED";
    this.reservedBalance -= ticket.amount;
    this.recordEvent(
      "TIMELOCK_EXECUTED",
      `Finalized Ticket #${ticket.id}: Released ${ticket.amount.toLocaleString("en-US")} TARI to ${ticket.recipient.slice(0, 20)}... at Epoch #${this.currentEpoch}.`
    );
    return { status: "FINALIZED", ticket, snapshot: this.getStateSnapshot() };
  }

  cancelTicket(ticketId) {
    const ticket = this.queue.find((item) => item.id === Number(ticketId));
    if (!ticket || ticket.status !== "QUEUED") {
      return this.rejectTransfer("TicketNotAvailable: Ticket not found or already resolved.");
    }
    ticket.status = "CANCELLED";
    this.reservedBalance -= ticket.amount;
    this.vaultBalance += ticket.amount;
    this.recordEvent(
      "TIMELOCK_CANCELLED",
      `Guardian clawed back Ticket #${ticket.id} (${ticket.amount.toLocaleString("en-US")} TARI restored to active vault balance).`
    );
    return { status: "CANCELLED", ticket, snapshot: this.getStateSnapshot() };
  }

  rejectTransfer(reason) {
    this.recordEvent("REJECTED", reason);
    return { status: "REJECTED", reason, snapshot: this.getStateSnapshot() };
  }

  recordEvent(type, summary) {
    this.eventLog.unshift({
      epoch: this.currentEpoch,
      type,
      summary,
    });
  }
}

/**
 * Probes for the Sapient Web Extension (`window.tari`) or queries a Tari Ootle Indexer JSON-RPC endpoint.
 */
export async function probeLiveOotleEnvironment(rpcUrl) {
  const hasSapient = typeof window !== "undefined" && Boolean(window.tari);
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3200);
    const response = await fetch(rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "get_identity", params: [] }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (response.ok) {
      const payload = await response.json();
      return {
        sapientDetected: hasSapient,
        indexerOnline: true,
        indexerIdentity: payload.result || { status: "Connected" },
      };
    }
  } catch (_err) {
    // Browser CORS or offline environment falls back gracefully to deterministic local engine.
  }
  return {
    sapientDetected: hasSapient,
    indexerOnline: false,
    indexerIdentity: null,
  };
}
