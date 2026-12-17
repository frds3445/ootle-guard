# ootle-guard

[![CI](https://github.com/frds3445/ootle-guard/actions/workflows/ci.yml/badge.svg)](https://github.com/frds3445/ootle-guard/actions/workflows/ci.yml)

Pre-flight manifest firewall, RFC 8949 bounded CBOR substate decoder, live Tari Ootle Mainnet WASM V2 ABI inspector, and circuit-breaker treasury vault written in Rust and zero-dependency ES2022 JavaScript.

Live Workbench: [https://frds3445.github.io/ootle-guard/](https://frds3445.github.io/ootle-guard/)

## Modules and Security Controls

| Component | File | Security Enforcement |
| :--- | :--- | :--- |
| Rust vault template | `contracts/ootle_guard/src/lib.rs` | Enforces per-epoch spend caps (25,000 TARI default), +5 epoch time-locked withdrawal queues, 2x single-tx anomaly circuit-breaker freeze, destination allowlists, and two-phase `fee_instructions` solvency before main execution |
| FIPS 180-4 SHA-256 module | `contracts/ootle_guard/src/sha256.rs` | Implements zero-dependency SHA-256 compression (`Sha256Hasher`) and length-prefixed `LengthPrefixedBuffer` preimages for time-lock ticket commitments, tested against NIST FIPS 180-4 vectors |
| RFC 8949 CBOR codec | `src/engine/cbor_codec.js` | Encodes explicit 0x78 / 0x79 / 0x7a length headers for UTF-8 strings up to 4 GiB boundaries, checks `Number.MAX_SAFE_INTEGER` integer limits, and decodes Base64 component substate trees without external packages |
| Live indexer ABI auditor | `src/engine/indexer_live.js` | Rejects path-traversal or malformed `template_<64-hex>` / `component_<64-hex>` identifiers prior to HTTPS queries against Tari Ootle indexers and audits `&mut self` vs. fund-moving ABI surfaces |
| Static security workbench | `index.html`, `src/ui/app.js`, `src/ui/visuals_3d.js` | Ships under strict `script-src 'self'` CSP headers, escapes all dynamic HTML fields (including single quotes), supports keyboard tab navigation (`1` to `4`), and renders matte chiaroscuro 3D faceted polyhedra on High-DPI Canvas |

## Verification

```bash
cargo test --manifest-path contracts/ootle_guard/Cargo.toml
node tests/verify_engine.mjs
```

The core Rust workspace ([`contracts/ootle_guard`](contracts/ootle_guard/Cargo.toml)) runs 8 unit tests covering immediate limit execution, domain-separated SHA-256 NIST vectors, matured time-lock settlement, anomaly circuit-breaker freeze, epoch rollover quota resets, allowlist / unfreeze access control, and two-phase fee-intent burn/settlement. `tests/verify_engine.mjs` validates manifest risk rules, >255-byte CBOR `0x79` framing, path-traversal rejection in `fetchLiveTemplateAbi`, and treasury queue state transitions.

## Operational Boundaries and Non-Goals

Browser workbench simulation executes vault and manifest rules locally in JavaScript while live ABI inspection queries read-only public Tari Ootle indexer REST endpoints (`indexer-a.ootle.tari.com`, `indexer-b.ootle.tari.com`, `ootle-indexer-a.tari.com`); the workbench never prompts for seed phrases or private keys. Deployed on-chain enforcement requires publishing the Rust crate compiled to Tari WASM32 targets via the upstream Tari Ootle validator deployment workflow.

## Security Policy

Report contract accounting bugs, CBOR framing errors, indexer validation bypasses, or UI XSS flaws per [SECURITY.md](SECURITY.md).
