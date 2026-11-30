# OotleGuard: Pre-Flight Manifest Firewall, WASM V2 ABI Inspector, and Circuit-Breaker Treasury Vault for Tari Ootle

Live Web Application: https://frds3445.github.io/ootle-guard/

License: MIT (`LICENSE`)

## Overview

On Tari Ootle L2, a transaction manifest combines two-phase fee-intent reservation (`pay_fee` and `pay_fee_confidential`), cross-template WASM calls, revealed or Pedersen-committed bucket transfers, and versioned CBOR component substates.

Before broadcasting a transaction or delegating spending access to an automated agent or operator, builders need to verify four invariants:

1. **Fee-intent headroom:** Validator fee instructions lock and charge the fee pool before main instructions run. Under-metered confidential range proofs (`O(N log N)` weight) or duplicate `pay_fee` calls abort the transaction after deducting `max_fee`.
2. **Target WASM ABI surface:** Callers need to inspect the live `V2` ABI of a published `template_<hex>` on Ootle Mainnet to see which methods mutate state (`&mut self`) or move `Bucket` and `Vault` funds.
3. **On-chain privacy exposure:** Combining an L1 `claim_burn`, a `withdraw_revealed` bucket, or a plaintext CBOR memo inside a confidential flow exposes amounts and links substates on public indexers (`explorer.tari.mw`).
4. **Treasury outflow bounds:** Standard account components do not enforce per-epoch spending caps, time-locked queues for large withdrawals, or automatic circuit-breaker freezes on anomalous drain attempts.

OotleGuard pairs the `OotleGuardVault` Rust smart contract template (`contracts/ootle_guard/src/lib.rs`) with a browser-based 4-tab security workbench connected to the public Tari Ootle Mainnet and Esmeralda indexers.

## Architecture

### 1. Pre-Flight Manifest & Fee-Intent Firewall (`src/engine/analyzer.js`)
- Evaluates transaction manifests before broadcast against instruction weight, confidential Pedersen commitment proof costs, and L1 burn claim verification.
- Flags structural and economic hazards:
  - `OG-101`: Missing fee-intent instruction (`pay_fee` or `pay_fee_confidential`).
  - `OG-102`: Duplicate `pay_fee` instruction over-locking validator fee-pool substates.
  - `OG-103`: Fee-intent exhaustion trap (`declaredFee < estimatedRequiredFee`).
  - `OG-201`: Target WASM template address not present in the vault allowlist.
  - `OG-301` and `OG-302`: Single-transaction anomaly threshold (`> 2x single_tx_limit`) and high-value time-lock routing.
  - `OG-401` and `OG-402`: Plaintext revealed bucket or memo leakage and L1-to-L2 burn claim correlation.

### 2. `OotleGuardVault` Rust Smart Contract Template (`contracts/ootle_guard/src/lib.rs`)
- **Per-epoch spend cap (`epoch_spend_cap`):** Enforces a 25,000 TARI ceiling per consensus epoch and resets automatically when the epoch advances.
- **Single-transaction limit and +5 epoch time-lock (`single_tx_limit`):** Outflows above 10,000 TARI enter a +5 epoch queue bound by a domain-separated 256-bit ticket commitment (`tari.ootle.guard.ticket.v1`). The owner or guardian can execute a clawback (`cancel_timelocked`) before maturation.
- **Anomaly circuit breaker (`auto_freeze_on_anomaly`):** Outflows exceeding `2x single_tx_limit` (20,000 TARI) or targeting an unallowlisted template set `frozen = true`, halting all outflows until explicit owner recovery.
- **Two-phase fee-intent simulation (`evaluate_with_fee_intent`):** Models fee deduction prior to main transfer execution, returning `FeeIntentExhausted { burned_fee }` when under-metered.

### 3. Live Mainnet WASM V2 ABI & RFC 8949 CBOR Substate Inspector (`src/engine/indexer_live.js` & `src/engine/cbor_codec.js`)
- Queries `https://indexer-b.ootle.tari.com/epoch-manager/stats` and `/templates/<hash>` to inspect live Ootle Mainnet templates (`SignalDesk`, `Semvi`, `OotleSplit`, `SteadyPayroll`, `SignalForecasts`, `SignalFollows`).
- Implements a bounded RFC 8949 CBOR binary decoder (`MAX_CBOR_DEPTH = 8`) that parses base64 component substates (`/substates/component_...`), resolves Tari binary tags (`128` for `ComponentAddress`, `131` for `ResourceAddress`, `132` for `VaultId`), and encodes `InstructionArg::Literal` CBOR hex arguments for Sapient (`window.tari`).

### 4. Deterministic SHA-256 Pre-Flight Receipts
- Computes a canonical JSON attestation and WebCrypto SHA-256 commitment digest (`og_receipt_...`) binding network, consensus epoch, verdict, risk score, fee headroom, and target template hash.

## Repository Layout

```text
ootle-guard/
├── contracts/
│   └── ootle_guard/
│       ├── Cargo.toml          # Rust smart contract package manifest (MIT)
│       └── src/lib.rs          # OotleGuardVault component state machine and 7 unit tests
├── src/
│   ├── engine/
│   │   ├── analyzer.js         # Pre-flight manifest firewall and privacy exposure matrix
│   │   ├── cbor_codec.js       # Bounded RFC 8949 CBOR AST decoder and Literal hex encoder
│   │   ├── indexer_live.js     # Live Ootle Mainnet and Esmeralda REST client
│   │   ├── presets.js          # Mainnet template hashes and 5 simulation presets
│   │   └── simulator.js        # Browser state machine mirror of OotleGuardVault
│   └── ui/
│       ├── app.js              # 4-tab workbench controller
│       └── visuals_3d.js       # 3D dot-matrix block forge, WebGL cobe globe, gap wallpaper
├── tests/
│   └── verify_engine.mjs       # Automated Node.js verification suite
├── favicon.svg                 # Isometric vector icon
├── index.html                  # Standalone web application
├── styles.css                  # Optical glass and full-viewport layout stylesheet
└── LICENSE                     # MIT License
```

## Local Verification

Run the Rust smart contract test suite:
```bash
cd contracts/ootle_guard
cargo test
```

Run the JavaScript engine and CBOR codec test suite:
```bash
node tests/verify_engine.mjs
```

Serve the web application locally:
```bash
python3 -m http.server 8080
```
