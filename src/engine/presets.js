// Reference registry of verified Tari Ootle Mainnet templates and diagnostic
// transaction manifest scenarios used by the Pre-Flight Firewall and Vault Simulator.

export const NETWORK_PROFILES = {
  mainnet: {
    id: "mainnet",
    label: "Tari Ootle Mainnet",
    addressPrefix: "otl_main_1",
    defaultEpoch: 39788,
    explorerBase: "https://explorer.tari.mw",
    indexerRestUrl: "https://indexer-b.ootle.tari.com",
  },
  esmeralda: {
    id: "esmeralda",
    label: "Esmeralda Testnet",
    addressPrefix: "otl_esme_1",
    defaultEpoch: 13524,
    explorerBase: "https://esmeralda.explorer.tari.mw",
    indexerRestUrl: "https://ootle-indexer-a.tari.com",
  },
};

export const VERIFIED_MAINNET_TEMPLATES = [
  {
    name: "SignalDesk (Sealed Calls & Dispute Registry)",
    address: "template_65d9bbc931d306d2de9b235d7a0272f0dae05d061ed38f3c09467b972289b455",
    publishedUtc: "2026-11-11T05:30:46Z",
    category: "Mainnet Live WASM",
    verified: true,
  },
  {
    name: "Semvi (Idempotent Payout Registry)",
    address: "template_84f1d72f8b9e38d104e639de9fcce8d6f71098daa825c56ea0b2772d35f60580",
    publishedUtc: "2026-11-20T08:16:21Z",
    category: "Mainnet Live WASM",
    verified: true,
  },
  {
    name: "OotleSplit (Revenue & Prize Splitter)",
    address: "template_6494a4fe7ea2de9276aada3b77086dfc14242fe4b96629a694745b24e49fb2d2",
    publishedUtc: "2026-11-20T19:57:45Z",
    category: "Mainnet Live WASM",
    verified: true,
  },
  {
    name: "SteadyPayroll (Confidential Runway Vault)",
    address: "template_54d64fdd5af8a40fe9331611e1f37f473c1bf670f32523e2b093d704e76e3983",
    publishedUtc: "2026-11-20T18:24:14Z",
    category: "Mainnet Live WASM",
    verified: true,
  },
  {
    name: "SignalForecasts (Time-Locked League Board)",
    address: "template_4e58dcb438e1d69b99b6991d61f33cd26bd9866c59cdf86ef23e9f493f170f49",
    publishedUtc: "2026-11-11T05:30:50Z",
    category: "Mainnet Live WASM",
    verified: true,
  },
  {
    name: "SignalFollows (On-Chain Graph Registry)",
    address: "template_b622b0ada7ee233eabe33d7111c641ebdbd281e877bb217c6f32d287e250eecf",
    publishedUtc: "2026-11-11T05:30:52Z",
    category: "Mainnet Live WASM",
    verified: true,
  },
];

export const SAMPLE_LIVE_SUBSTATES = {
  esmeralda_desk: "component_7642b21d9fbb21239d2307e57f3cf27a5baf80e4ec3874d28e702ac97585d294",
  esmeralda_board: "component_52c459f0c75989e45ecaec5d9ce39712ebc13ebd06dabf8f6005ed3813b5875a",
};

export const MANIFEST_SCENARIOS = {
  safe_stealth: {
    id: "safe_stealth",
    title: "1. Safe Stealth Vault Settlement (Pass)",
    badge: "PASS · STEALTH",
    intentAmount: 6000,
    maxFee: 1350,
    stealthMode: true,
    recipient: "otl_main_19k4x7v2m8q0p3w5n6r8t2y4u7i9o0p2a4s6d8f",
    targetTemplate: "template_65d9bbc931d306d2de9b235d7a0272f0dae05d061ed38f3c09467b972289b455",
    manifestCode: `// Tari Ootle Manifest: Guarded Confidential Settlement
let vault = global!["component_ootleguard_treasury_01"];
let recipient = Address("otl_main_19k4x7v2m8q0p3w5n6r8t2y4u7i9o0p2a4s6d8f");

// Fee intent reserves 1,350 uTARI from owner fee pool prior to main instructions
vault.pay_fee_confidential(1350);

// Execute confidential commitment transfer within single_tx_limit (10,000 TARI)
let stealth_bucket = vault.withdraw_confidential(6000, "template_65d9bbc931d306d2de9b235d7a0272f0dae05d061ed38f3c09467b972289b455");
recipient.deposit_whisper(stealth_bucket);`,
  },

  timelock_high_value: {
    id: "timelock_high_value",
    title: "2. High-Value Treasury Outflow (Time-Locked +5 Epochs)",
    badge: "TIMELOCK · +5 EPOCHS",
    intentAmount: 15000,
    maxFee: 1400,
    stealthMode: true,
    recipient: "otl_main_17b3n9m4k2j8h5g6f1d3s5a7q9w2e4r6t8y0u1i",
    targetTemplate: "template_84f1d72f8b9e38d104e639de9fcce8d6f71098daa825c56ea0b2772d35f60580",
    manifestCode: `// Tari Ootle Manifest: Milestone Payout Exceeding Single-Tx Limit (10,000 TARI)
let vault = global!["component_ootleguard_treasury_01"];
let supplier = Address("otl_main_17b3n9m4k2j8h5g6f1d3s5a7q9w2e4r6t8y0u1i");

vault.pay_fee(1400);

// Exceeds 10,000 TARI immediate limit but within 25,000 TARI epoch cap:
// OotleGuard automatically reserves funds in a 5-epoch time-lock queue.
let ticket_id = vault.evaluate_transfer(supplier, 15000, "template_84f1d72f8b9e38d104e639de9fcce8d6f71098daa825c56ea0b2772d35f60580");`,
  },

  circuit_breaker_drain: {
    id: "circuit_breaker_drain",
    title: "3. Anomalous Drain Exploit (>2x Limit -> Circuit Breaker Freeze)",
    badge: "CRITICAL · AUTO-FREEZE",
    intentAmount: 25000,
    maxFee: 1200,
    stealthMode: false,
    recipient: "otl_main_1attacker99x8c7v6b5n4m3l2k1j0h9g8f7d6s5",
    targetTemplate: "template_deafbeef000000000000000000000000000000000000000000000000unverified",
    manifestCode: `// Tari Ootle Manifest: Compromised Agent Attempting Full Epoch Cap Drain
let vault = global!["component_ootleguard_treasury_01"];
let drainer = Address("otl_main_1attacker99x8c7v6b5n4m3l2k1j0h9g8f7d6s5");

vault.pay_fee(1200);

// 25,000 TARI exceeds 2x single_tx_limit (20,000 TARI) AND invokes unverified template:
// OotleGuard trips the circuit breaker and freezes all vault outflows immediately.
let bucket = vault.withdraw_revealed(25000, "template_deafbeef000000000000000000000000000000000000000000000000unverified");
drainer.deposit(bucket);`,
  },

  fee_exhaust_trap: {
    id: "fee_exhaust_trap",
    title: "4. Fee-Intent Exhaustion & Duplicate PayFee Hazard (Pre-Flight Blocked)",
    badge: "BLOCKED · FEE TRAP",
    intentAmount: 4200,
    maxFee: 120,
    stealthMode: false,
    recipient: "otl_main_14z8x6c2v9b3n7m1q5w8e3r6t9y2u5i8o1p4a7s",
    targetTemplate: "template_65d9bbc931d306d2de9b235d7a0272f0dae05d061ed38f3c09467b972289b455",
    manifestCode: `// Tari Ootle Manifest: Under-Metered Confidential Move + Duplicate pay_fee
let vault = global!["component_ootleguard_treasury_01"];
let dest = Address("otl_main_14z8x6c2v9b3n7m1q5w8e3r6t9y2u5i8o1p4a7s");

// Hazard 1: 120 uTARI fee is below the runtime weight of 12 confidential commitment moves
vault.pay_fee(120);
// Hazard 2: Duplicate pay_fee instruction in the same manifest doubles fee-pool lock
vault.pay_fee(120);

let b1 = vault.take_confidential_batch(12, 4200);
dest.deposit(b1);`,
  },

  privacy_leak_burn: {
    id: "privacy_leak_burn",
    title: "5. L1 Burn Claim + Revealed Memo Linkage (Privacy Warning)",
    badge: "PRIVACY · LINKAGE",
    intentAmount: 9500,
    maxFee: 1150,
    stealthMode: false,
    recipient: "otl_main_15m9n3b7v2c6x0z4l8k2j6h0g4f8d2s6a0p4o8i",
    targetTemplate: "template_54d64fdd5af8a40fe9331611e1f37f473c1bf670f32523e2b093d704e76e3983",
    manifestCode: `// Tari Ootle Manifest: L1->L2 ClaimBurn with Revealed Amount & Plaintext Memo
let account = global!["component_user_account_01"];
let payroll = Address("otl_main_15m9n3b7v2c6x0z4l8k2j6h0g4f8d2s6a0p4o8i");

account.pay_fee(1150);
// ClaimBurn reveals exact L1 burn commitment and links L1 UTXO to L2 account substate
account.claim_burn("burn_proof_99481a0c7f2e", 9500);
let revealed_bucket = account.withdraw_revealed(9500);
payroll.deposit_with_memo(revealed_bucket, "payroll_november_invoice_442");`,
  },
};
