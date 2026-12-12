# ADR-0001 — Rebuild v2 in place on a long-lived branch

- **Status:** Accepted
- **Date:** 2026-12-12
- **Ruling:** Steward, 2026-12-06, re-baselined 2026-12-10

## Context

The extension predates the design model, the split-marker protocol, and
the dashboard-extension handshake. The 2026-12-06 wave plan (DEV-555)
considered a fresh repository, and the earlier handshake card (DEV-533)
even recorded "a new repository" as its assumption. Meanwhile the v1
extension is live: users hold seed phrases written by today's
derivation, and the v1 patch line still ships from `master`.

A fresh repository would orphan the characterized storage (users'
wallets live in v1's `chrome.storage.local` keys), split the history of
the protocol constants, and give the rebuild nowhere to inherit the
characterization suite.

## Decision

Rebuild the extension end to end as v2 in place, on the long-lived
branch `maff1989/dev-555-rebuild-the-rank-extension-as-v2-on-the`, with
wave branches cut from it (W0's is
`maff1989/dev-556-v2-w0-substrate-and-characterization-tests`). Nothing
survives as-is and nothing is silently dropped: each surface is
characterized first (tests pinning current behavior), then rebuilt, then
the old code is deleted per surface once its replacement passes the
parity gate.

## Consequences

- **Characterization gates every replacement.** The suite in
  `__tests__/` pins BIP44 derivation, OP_RETURN shape, send and
  consolidation semantics, instance proof-of-work, BlockDataSig headers,
  and the parsers. A replacement surface passes when it reproduces the
  pins or when a pin is deliberately changed with a reviewed decision.
- **One release line.** v2.0 is the only 2nd-Kings-capable extension
  release; there is no bridge release (DEV-507 stays canceled). The
  checkpoint ruling of 2026-12-10 keeps the DEV-567 v1 patch as the
  explicit fallback if W0 through W2 are not green by 2026-12-16.
- **The dashboard-side record is amended, not this file's burden.**
  ADR-0011's "new repository" context line was amended on the dashboard
  side (merged 2026-12-10); this ADR is the extension-side record.
- **Old code is deleted, not deprecated.** Deleted per surface as its
  replacement passes the parity gate; the diff history carries what the
  v1 code looked like, and the characterization suite carries what it
  did.
