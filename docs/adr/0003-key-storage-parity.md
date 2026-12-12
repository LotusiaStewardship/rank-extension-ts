# ADR-0003 — Key storage stays at v1 parity for v2.0

- **Status:** Accepted
- **Date:** 2026-12-12
- **Ruling:** Steward, 2026-12-06 (epic DEV-555)

## Context

Today the seed phrase, the extended private key, the signing key in WIF
form, the script payload, and the UTXO cache sit in
`chrome.storage.local` under `local:wallet:*` keys, written by the
background stores. That is not a hardened design: any extension-page
compromise or local malware with extension-debug access reads the seed.
The rebuild must not change storage semantics silently, because users'
existing wallets load through exactly these keys, and the W2 parity gate
compares the rebuild against the characterized behavior.

Hardening (encryption at rest, biometric gating, or a non-extractable
key path) is real work with migration risk, and it must not be smuggled
into a rebuild whose first obligation is to reproduce v1 behavior.

## Decision

v2.0 keeps key storage at exact v1 parity: the same
`chrome.storage.local` keys, the same shapes, the same plaintext
semantics, as characterized. Hardening is filed follow-up DEV-561, out
of v2.0 scope.

## Consequences

- **Migration is a non-event for users.** A v1 install updates to v2.0
  and its wallet loads unchanged.
- **The known weakness is on record, not hidden.** The threat model and
  the hardening plan live with DEV-561; this ADR is the decision that
  v2.0 ships without it.
- **The parity gate stays honest.** Because storage is in scope for
  characterization, a rebuild PR that touches a storage key or shape
  fails the parity gate loudly instead of diverging silently.
- **Knowingly not done here:** encryption at rest, hardware-backed keys,
  and any storage schema change.
