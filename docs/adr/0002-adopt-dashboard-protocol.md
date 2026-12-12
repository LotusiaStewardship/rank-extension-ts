# ADR-0002 — Adopt the dashboard-extension protocol v1 as the contract

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

The extension will talk to the dashboard (`web.lotusia.org`) as a peer,
and the handshake cannot be designed twice: the dashboard implemented
its client seam first and wrote the contract down as ADR-0011 with the
wire spec in `rank-dashboard/docs/specs/extension-protocol.md` (protocol
v1, capabilities `vote` and `reveal`). The hard constraint is trust: a
page can forge anything on `window.postMessage`, so `connected` must be
reachable only through an authenticated channel the page cannot mint
(`chrome.runtime` messaging from the gateway origin listed in the
manifest's `externally_connectable`).

Rebuilding the extension without adopting that contract would fork the
handshake and let the two sides drift into incompatible states on a
public surface.

## Decision

Adopt the dashboard-extension protocol as written: dashboard ADR-0011
plus `docs/specs/extension-protocol.md` are the contract for W1's
extension-side implementation. The spec lives on the dashboard side;
this repository implements it and links it, and does not copy or fork
it. Three states (`unknown`, `not-installed`, `connected(version)`);
discovery and fallback over an origin-validated, nonce-correlated
postMessage envelope; `connected` reachable only through the
authenticated `chrome.runtime` round-trip from `web.lotusia.org`;
heartbeats on the authenticated channel. The gateway origin is a
production constant recorded with DEV-297 / OQ-3.

## Consequences

- **The extension never handles the dashboard's trust.** The protocol
  carries version numbers and capability flags; keys, wallet state, and
  signing stay in Wallet. A future protocol addition that would give a
  page custody-adjacent data is rejected by this decision.
- **Spec changes are cross-repository.** A protocol edit lands in the
  dashboard repo first; this repo's W1 work tracks it, and the context
  contract in `docs/contexts/protocol/CONTEXT.md` points at it.
- **Vote casting stays internal.** Votes ride the extension's own chain
  client; the dashboard learns that a vote happened, never how to cast
  one.
