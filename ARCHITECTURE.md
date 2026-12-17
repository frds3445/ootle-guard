# Architecture: ootle-guard

Security checks span three independent stages: Rust contract invariants compiled and tested directly, deterministic JavaScript/Node pre-flight engine analysis, and static browser UI presentation over read-only HTTPS indexers.

```
[Manifest + Fee Intent]
          |
          v
  +-------------------------------+
  | Static Pre-Flight Firewall    |  analyzer.js + cbor_codec.js:
  |                               |  verifies fee headroom, RFC 8949 tags, template hex
  +-------------------------------+
          | optional live check
          v
  +-------------------------------+
  | Tari Ootle Indexer Client     |  indexer_live.js: regex-validated GET to public
  |                               |  /templates/<64-hex> and /substates/<64-hex>
  +-------------------------------+
          | contract invariants
          v
  +-------------------------------+
  | OotleGuardVault (Rust)        |  lib.rs + sha256.rs: two-phase fee reservation,
  |                               |  +5 epoch time-lock, 2x anomaly freeze, SHA-256 commitments
  +-------------------------------+
```

## Accounting Invariants

Time-locked withdrawals move funds out of spendable quota into `reserved_balance` immediately at queue insertion so multiple concurrent tickets cannot overcommit a single epoch balance. Commitment hashes use explicit 32-bit field lengths in `LengthPrefixedBuffer` so variable-length recipient strings cannot shift boundaries against amount or epoch integers.
