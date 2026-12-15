# Context map

Last updated: 2026-12-15

rank-extension-ts is a single WXT Manifest V3 browser extension. The code is
partitioned into four bounded contexts. The popup and content script run in
different extension worlds and share state through WXT extension storage and
typed messaging.

## Contexts

| Context | Responsibility | Owns |
|---|---|---|
| `wallet` | Holds the HD wallet, tracks UTXOs and chain state, and crafts and broadcasts Lotus sends, UTXO consolidation, and RANK vote transactions. | `entrypoints/background/modules/wallet.ts`, `entrypoints/background/stores/wallet.ts`, `entrypoints/background/messaging/wallet.ts`, `utils/chain-anchor.ts`, `utils/marker.ts` |
| `instance` | Maintains the extension instance identity, Stewardship registration, BlockDataSig authorization, and per-profile and per-post metadata caches. | `entrypoints/background/modules/instance.ts`, `entrypoints/background/stores/instance.ts`, `entrypoints/background/messaging/instance.ts`, instance helpers in `utils/functions.ts` |
| `twitter-content` | Runs on X.com pages: parses posts and profiles, injects vote buttons and reputation badges, blurs or hides content, and submits votes. | `entrypoints/twitter.content/**`, `utils/types.ts` |
| `popup` | Provides the extension popup UI: home stats, receive, give, settings, and wallet restore and reveal flows. Owns the user settings contract consumed by the content script. | `entrypoints/popup/**`, `components/**`, `entrypoints/background/stores/settings.ts` |

`entrypoints/background/index.ts` is the background composition root. It wires
the wallet and instance messaging handlers and validates that every message
sender ID matches `browser.runtime.id`.

## Relationships

- `popup` to `wallet`: sends `popup:*` RPC messages
  (`popup:loadWalletState`, `popup:initializeWallet`,
  `popup:needsUtxoConsolidation`, `popup:defragWallet`, `popup:sendLotus`,
  `popup:loadSigningKey`, `popup:loadSeedPhrase`) through `walletMessaging`,
  and watches wallet storage items (`balance`, `scriptPayload`, `tipHeight`,
  `tipHash`) through `walletStore`.
- `popup` to `instance`: reads and writes instance storage through
  `instanceStore`, watches `instanceId`, and uses `InstanceTools` and
  `authorizedFetch` to answer BlockDataSig challenges with a signature from the
  wallet signing key. It also holds the `popup:registerInstance` message
  contract.
- `popup` owns settings; `twitter-content` watches the same settings storage
  items (`voteAmount`, `autoBlurPosts`, `autoHideProfiles`, `autoHideThreshold`,
  `autoHidePositiveVoteToggle`, `autoHidePositiveVoteThreshold`,
  `autoHideIfDownvoted`).
- `twitter-content` to `wallet`: reads the wallet `scriptPayload` from
  `walletStore` and sends `content-script:submitRankVote` through
  `walletMessaging`. The wallet exposes `content-script:getScriptPayload`.
- `twitter-content` to `instance`: reads and writes `PostMeta` and `ProfileMeta`
  through `instanceStore`, namespaced by the wallet `scriptPayload` and platform.
- `wallet` and `instance` both read and write extension storage directly.
  Cross-context access in this repository is through shared store modules and
  typed messages rather than a network boundary.

## External systems

| System | Interaction |
|---|---|
| X.com | `twitter-content` attaches to `div#react-root` in an isolated world at `document_end`, reads DOM attributes and URLs, and mutates post cards and avatars. |
| RANK API (`https://rank.lotusia.org/api/v1`) | `twitter-content` reads rankings for profiles and posts; `instance` posts to `/instance/register`; `popup` reads `/wallet/summary/...` and `/stats/...`. |
| Chronik (`https://chronik.lotusia.org`) | `wallet` queries the UTXO set, subscribes to its P2PKH script over WebSocket, validates UTXOs, fetches block timestamps, and broadcasts transactions. |
| Lotus chain | `wallet` signs sends and RANK votes with the active chain anchor and fork ID from `utils/chain-anchor.ts`. |

## Shared kernel

`xpi-ts/lib/lokad` supplies RANK output types and encoding, `xpi-ts/lib/bitcore`
supplies wallet primitives and chain activation constants, `chronik-client`
supplies the Chronik client, and `@webext-core/messaging` supplies typed
extension messaging. `utils/constants.ts` and the general conversion helpers in
`utils/functions.ts` are shared across contexts.

## Open questions

- The settings store lives with the popup context in the code but is a shared
  contract with `twitter-content`; a future split could give settings its own
  context if it grows beyond the seven current settings.
- The `popup:registerInstance` message and
  `components/forms/RegisterInstance.vue` exist, but no mounted popup component
  currently sends the message.
- The repository calls transaction base units satoshis and converts with
  1 XPI = 1,000,000 satoshis (6 decimals, matching `xpi-ts`), while the
  monorepo glossary still states 10^8. Confirm before editing either document.
