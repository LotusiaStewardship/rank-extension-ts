# Protocol context contract

**Last updated:** 2026-12-12

## Responsibility

Protocol is every conversation this extension has with a service, plus
the identity it presents: instance registration and its proof-of-work,
the BlockDataSig authentication cycle against the RANK API, the chronik
endpoint configuration, and (W1) the dashboard-extension handshake. It
carries identifiers and signed outcomes, never keys.

## Owns

- **Instance identity (`utils/functions.ts` `newInstance`):** the mined
  `sha256(runtimeId:startTime:nonce)` id at difficulty 4, persisted in
  the instance store (pinned in
  `__tests__/characterization-instance.test.ts`).
- **The auth cycle (`entrypoints/background/modules/instance.ts`):**
  parsing the `WWW-Authenticate: BlockDataSig` challenge (blockhash,
  blockheight), building the base64 Authorization payload, and the
  420-block expiry check (pinned in the same file's tests, including the
  pinned mismatch between the builder's base64 form and the parser's
  raw form).
- **Service endpoints (`utils/constants.ts`):** the RANK API, chronik,
  and explorer origins, and the manifest `host_permissions` /
  `externally_connectable` that authorize them.
- **The dashboard handshake (W1):** the extension side of protocol v1,
  implemented in `utils/extension-protocol.ts` (the pure contract:
  envelope, channel pinning, origins, nonce ledger, builders, handlers),
  `entrypoints/dashboard.content/index.ts` (the postMessage presence
  responder on the dashboard origin), and
  `entrypoints/background/modules/dashboard.ts` (the authenticated
  connect / heartbeat / state driver behind the manifest's
  `externally_connectable` list). `connected(version)` is reachable only
  through the `chrome.runtime` channel from the gateway origin;
  postMessage answers presence only and a connect-ack there is a forgery
  tell (dashboard ADR-0011).

## Invariants

1. **Protocol never sees key material.** It authenticates an instance,
   not a wallet; a message type that would carry custody-adjacent data
   to a page or service is out of bounds by contract, not just by
   convention.
2. **Connected is reachable only through the authenticated channel.**
   Anything claiming `connected` over postMessage is a forgery tell and
   is dropped (dashboard ADR-0011, section Decision, clause 2).
3. **Origins are explicit constants.** Services are addressed through
   `utils/constants.ts` and the manifest; no service URL is composed at
   runtime.
4. **The envelope is versioned.** Protocol major version 1; the two
   sides evolve within it without breaking the handshake.

## Contracts

### Requires (upstream)

- **RANK API (`rank-backend-ts` deployment):** rankings, registration,
  challenges. Authenticated through this context's BlockDataSig cycle.
- **`rank-dashboard/docs/specs/extension-protocol.md`:** the protocol v1
  contract for the dashboard handshake (adopted by ADR-0002); the spec
  lives on the dashboard side and is implemented, not copied, here.

### Exposes (downstream)

- **To Wallet:** authenticated fetches and broadcast-backed reads.
- **To Curation:** cached, authenticated ranking data for rendering.
- **To the dashboard (W1):** presence discovery and the authenticated
  connect round-trip with capability flags (`vote`, `reveal`).

## Open questions

The pinned sharp edges (an 11-digit blockheight truncates to ten; the
Authorization builder and parser disagree about base64) are recorded in
the characterization suite and return with the W1 protocol rebuild.
