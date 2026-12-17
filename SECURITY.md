# Security Policy

## Scope

This repository contains the `ootle_guard` Rust smart contract template (Epoch Spend Cap, +5 Epoch Time-Lock, Circuit Breaker, Two-Phase Fee-Intent Reservation, FIPS 180-4 SHA-256 domain commitments), a strict RFC 8949 CBOR/ABI substate inspection engine, and an interactive static security workbench.

## Supported Versions

Only the current tip of the `main` branch receives security updates.

## Reporting a Vulnerability

Do not open public issues for smart-contract accounting invariant breaks, integer overflow in epoch caps, fee-intent bypasses, CBOR length-header truncation bugs, or DOM XSS in the workbench UI.

Send private reports via GitHub Private Vulnerability Reporting, `frds3445@gmail.com`, or `security@kalopsia.me` with failing test assertions, CBOR hex payloads, or contract call traces.

Initial triage response is sent within 72 hours, followed by patch verification before disclosure.
