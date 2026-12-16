# OotleGuard: Pre-Flight Manifest Firewall, WASM V2 ABI Inspector, and Circuit-Breaker Treasury Vault for Tari Ootle

Live Web Application (100% client-side, zero login): https://frds3445.github.io/ootle-guard/  
License: MIT (`LICENSE`)

## Overview

On Tari Ootle L2, a transaction manifest combines two-phase fee-intent reservation (`pay_fee` and `pay_fee_confidential`), cross-template WASM calls, revealed or Pedersen-committed bucket transfers, and versioned CBOR component substates.

Before broadcasting a transaction or delegating spending access to an automated agent or operator, builders need to verify four invariants:

1. **Fee-intent headroom:** Validator fee instructions lock and charge the fee pool before main instructions run. Under-metered confidential range proofs (`O(N log N)` weight) or duplicate `pay_fee` calls abort the transaction after deducting `max_fee`.
2. **Target WASM ABI surface:** Callers inspect the live `V2` ABI of a published `template_<hex>` on Ootle Mainnet to identify methods mutating state (`&mut self`) or moving `Bucket` and `Vault` funds.
3. **On-chain privacy exposure:** Combining an L1 `claim_burn`, a `withdraw_revealed` bucket, or a plaintext CBOR memo inside a confidential flow exposes amounts and links substates on public indexers.
4. **Treasury outflow bounds:** `OotleGuardVault` enforces per-epoch spending caps, +5 epoch time-locked queues for large withdrawals, and automatic circuit-breaker freezes on anomalous drain attempts.

## System Context (C4 Level 1)

```mermaid
flowchart LR
  Builder["Wallet Operator / AI Agent"] -->|"Draft Manifest"| Firewall["Pre-Flight Firewall (analyzer.js)"]
  Firewall -->|"Query V2 ABI & Substates"| Indexer["Tari Ootle Mainnet Indexer"]
  Firewall -->|"RFC 8949 Decode"| CBOR["Bounded CBOR Codec (MAX_DEPTH=8)"]
  Firewall -->|"Enforce Caps & Time-Lock"| Vault["OotleGuardVault Contract (Rust)"]
```

## Quickstart & Local Verification

Run the Rust smart contract test suite:

```bash
cd contracts/ootle_guard
cargo test
```

Run the JavaScript engine and CBOR codec test suite:

```bash
node tests/verify_engine.mjs
```

Serve the static workbench locally:

```bash
python3 -m http.server 8080
```

## Documentation Map (Diataxis)

- **Architecture, Threat Model & CBOR Wire Details:** [ARCHITECTURE.md](./ARCHITECTURE.md)
- **Tutorials & Automated Verification:** [tests/verify_engine.mjs](./tests/verify_engine.mjs)
- **Smart Contract Implementation:** [contracts/ootle_guard/src/lib.rs](./contracts/ootle_guard/src/lib.rs)
- **Browser Security Workbench:** [https://frds3445.github.io/ootle-guard/](https://frds3445.github.io/ootle-guard/)
