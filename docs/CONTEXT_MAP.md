# Context map

`rank-extension-ts` is a browser extension with three bounded contexts:
**Wallet** keeps the keys and the money, **Curation** is the on-page X
surface, and **Protocol** is everything that talks to services. The
extension is the only Lotusia surface that holds key material; every
other surface observes outcomes.

## Relationships

```text
+--------------------------------------------------------------------------+
|  PROTOCOL (in-repo)                       docs/contexts/protocol/        |
|  Instance identity, auth, service links   protocol/CONTEXT.md            |
|  Owns: instance PoW id, BlockDataSig,     (W1: dashboard handshake)      |
|  RANK API calls, chronik endpoint urls                                   |
+------+----------------------------------------+--------------------------+
       |  votes (signed burns)                  |  rankings, auth
       v                                        v
+-----------------------------------+     +--------------------------------+
|  WALLET (in-repo)                 |     |  SERVICES                      |
|  docs/contexts/wallet/CONTEXT.md  |     |  rank API, chronik, explorer   |
|  Owns: seed, keys, UTXO cache,    |     |  Upstream. Never see key       |
|  tx crafting, chain-anchor gate   |     |  material.                     |
+------+------------------------------------------+-----------------------+
       |  vote intent, wallet state                |  render rank, CTA
       v                                           v
+--------------------------------------------------------------------------+
|  CURATION (in-repo)                        docs/contexts/curation/       |
|  The X surface. Owns: selectors, parsers,  curation/CONTEXT.md           |
|  vote buttons, rank presentation                                          |
+--------------------------------------------------------------------------+
```

## Contexts

| Context | Responsibility | Owns |
|---|---|---|
| `wallet` | Custody and movement of Lotus: derivation, balances, sends, votes, consolidation, signing under the chain-anchor gate, and the v1-to-v2 migration marker. | `entrypoints/background/` (wallet module, stores including the migration store), `utils/functions.ts` (WalletBuilder), `utils/chain-anchor.ts`, `utils/marker.ts`. |
| `curation` | The X surface: read the DOM, render rank, collect vote intents, hand them to Wallet. | `entrypoints/twitter.content/` (selectors, parsers, overlay, shadow styles), `entrypoints/background/` post and profile meta caches. |
| `protocol` | Instance identity and every conversation with a service: the RANK API auth cycle, the chronik endpoints, and (W1) the dashboard-extension handshake. | `entrypoints/background/modules/instance.ts`, `utils/constants.ts` service URLs, the W1 protocol client. |

## External edges

- **Upstream: the RANK API** (`rank-backend-ts` deployments). Authenticated
  through Protocol's BlockDataSig cycle; never sees keys.
- **Upstream: chronik** (the chain indexer). Wallet subscribes and
  broadcasts, resyncs its stored chain state against the REST tip, and
  reads the node-served median-time-past per block; the chain-anchor
  gate resolves from that stored value, never from a per-send network
  call.
- **Peer: the dashboard** (`rank-dashboard`). Post-rebuild, the Curation
  and Wallet state a visitor sees there comes through the dashboard
  extension protocol (dashboard ADR-0011, protocol v1).
- **Upstream: `@lotusia/theme` and `@lotusia/ui`** (branding). Pinned npm
  releases; the design model is consumed, never forked.
- **Upstream: `xpi-ts`** (the SDK). Transaction crafting, the split
  marker, chain-anchor constants, and the lokad RANK codec all come from
  the pinned SDK release; this repo does not re-implement them.

## Rules that hold across contexts

1. **Keys never leave Wallet.** Curation and Protocol see signed
   outcomes, never seed phrases, xprvs, or WIFs.
2. **One direction of intent.** Curation proposes votes; Wallet disposes
   (signs, broadcasts, reconciles). No path signs outside Wallet.
3. **Amounts are decimal satoshi strings on any boundary.** Parse with
   `BigInt` (`1 XPI = 1,000,000 sats`); `Number()` loses precision.
4. **Every surface gates behind an initialized wallet and the migration marker.**
   A v1 upgrade without `local:migration:completed` opens the popup on the
   migration gate, gates the side panel shell and its wallet-touching pages
   behind the same marker, and the content script strip offers no vote
   actions until the marker lands. The marker is the only new key; v1 keys
   stay in place (ADR-0003).
