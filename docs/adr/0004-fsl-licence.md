# ADR-0004 — Licence the extension under FSL-1.1-ALv2

- **Status:** Accepted (licence text pending, see Consequences)
- **Date:** 2026-12-12
- **Ruling:** Steward, 2026-12-06 (epic DEV-555)

## Context

The repository ships today under MIT (committed at `LICENSE`), the house
default D-018 sets for Stewardship-owned protocol and library
repositories. The extension, however, is a public, user-facing product
surface in the same class as the dashboard: under MIT, a competing chain
or wallet vendor can fork the curation client wholesale and present it
as a substitute, sidestepping the source-sharing obligations FSL carries
and trading on the Lotusia identity.

The dashboard made the matching carve-out from D-018 first (dashboard
ADR-0009): FSL-1.1-ALv2 with NOTICE and TRADEMARKS.md. The extension is
the other public product surface and gets the same treatment, so both
halves of the public gateway carry identical terms.

The `LICENSE` file in the main checkout carries a pending, uncommitted
licence change owned by the Steward. Wave branches do not touch
`LICENSE`; the text change is the Steward's to land.

## Decision

Licence the extension under the Functional Source License, Version 1.1,
ALv2 Future License (`FSL-1.1-ALv2`) with copyright The Lotusia
Stewardship, paired with `NOTICE` (Apache-2.0 post-conversion
attribution) and `TRADEMARKS.md` (carving out LOTUSIA, RANK, and the
lotus device), exactly matching the dashboard's ADR-0009 pattern. This
is a deliberate public-surface carve-out from D-018, which continues to
govern the protocol libraries (`rank-backend-ts`, `rank-lib`, `xpi-ts`).

## Consequences

- **Competing clones are restricted** for two years from each release,
  with conversion to Apache-2.0 afterwards, identical to the dashboard.
- **The licence text itself is pending.** The committed `LICENSE` here is
  still MIT; the FSL text change is owned by the Steward (a pending
  change exists in the main checkout) and lands outside the wave
  branches. Until it lands, `NOTICE` states the intended licence and the
  transition, so the record and the shipped text never pretend to agree
  while they do not.
- **Trademarks ride with it.** `TRADEMARKS.md` reserves the brand the
  licence does not grant; forks must rebrand.
- **Knowingly not done here:** changing `LICENSE` from a wave branch.
