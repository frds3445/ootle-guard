# Architecture Overview (`ootle-guard`)

## C4 Level 2: Pre-Flight Manifest & Vault State Machine

```mermaid
flowchart TD
  Manifest["Transaction Manifest"] -->|"OG-101..OG-402 Checks"| Analyzer["src/engine/analyzer.js"]
  Analyzer -->|"Fetch /templates/{hash}"| LiveIndexer["src/engine/indexer_live.js"]
  LiveIndexer -->|"Base64 Substate"| Codec["src/engine/cbor_codec.js (MAX_CBOR_DEPTH = 8)"]
  Analyzer -->|"Canonical Receipt SHA-256"| Attest["og_receipt_..."]
  Attest -->|"Broadcast"| Vault["OotleGuardVault (contracts/ootle_guard/src/lib.rs)"]
```

## Security & Protocol Invariants

1. **Two-Phase Fee-Intent Simulation (`OG-101`, `OG-102`, `OG-103`):**
   Validator fee instructions deduct `max_fee` before executing main manifest calls. `evaluate_with_fee_intent` models fee reservation ahead of transfer logic, returning `FeeIntentExhausted { burned_fee }` when confidential Pedersen range proofs exceed declared headroom.
2. **Bounded RFC 8949 CBOR AST Decoding (`MAX_CBOR_DEPTH = 8`):**
   `src/engine/cbor_codec.js` enforces strict recursion bounds on untrusted Mainnet component substates while decoding Tari binary tags (`128` ComponentAddress, `131` ResourceAddress, `132` VaultId) and encoding `InstructionArg::Literal` CBOR hex parameters.
3. **Domain-Separated Treasury Circuit Breaker (`contracts/ootle_guard/src/lib.rs`):**
   - `epoch_spend_cap`: enforces a 25,000 TARI per-epoch outflow limit.
   - `single_tx_limit`: outflows above 10,000 TARI enter a +5 epoch queue committed under `tari.ootle.guard.ticket.v1`, allowing owner clawback (`cancel_timelocked`) before maturity.
   - `auto_freeze_on_anomaly`: outflows exceeding `2x single_tx_limit` (20,000 TARI) or targeting non-allowlisted WASM templates flip `frozen = true` until explicit owner recovery.

## Repository Layout

| Path | Role | Runtime |
| :--- | :--- | :--- |
| `contracts/ootle_guard/src/lib.rs` | `OotleGuardVault` contract & 7 unit tests | Rust / Tari WASM |
| `src/engine/analyzer.js` | Manifest firewall (`OG-101..OG-402`) | Browser / Node ESM |
| `src/engine/cbor_codec.js` | Bounded RFC 8949 CBOR codec | Browser / Node ESM |
| `src/engine/indexer_live.js` | Live Ootle Mainnet & Esmeralda REST client | Browser ESM |
| `tests/verify_engine.mjs` | Automated verification suite | Node.js |
