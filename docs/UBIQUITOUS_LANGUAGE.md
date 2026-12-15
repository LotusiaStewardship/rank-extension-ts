# Ubiquitous language

Last updated: 2026-12-15

Terms used by the code, tests, and docs of this repository. Definitions follow
the implementation; cross-repo protocol terms keep the meaning defined by
`xpi-ts`.

| Term | Meaning | Notes |
|---|---|---|
| Background | The extension service worker entrypoint in `entrypoints/background/index.ts`, which owns the wallet manager and message handlers. | Runs with `persistent: true` and `type: 'module'`. |
| RANK | The open protocol for decentralized reputation on the Lotus chain. A RANK transaction embeds platform, sentiment, profile ID, optional post ID, and burn amount in an `OP_RETURN` output. | Encoded with `xpi-ts/lib/lokad`; the paid output carries the vote amount and neutral outputs carry zero. |
| Sentiment | Direction of a RANK vote: `positive`, `negative`, or `neutral`. | Stored in `data-sentiment` on injected buttons. `positive` and `negative` are paid votes; `neutral` outputs are free context outputs. |
| Vote | A RANK transaction that records sentiment toward a post or profile. | The extension sends one paid output for the clicked post and up to two neutral outputs for other cached posts. |
| Vote amount | XPI amount burned per vote, set by the `voteAmount` setting (default 100 XPI) and converted to satoshis before submission. | Minimum UI value is 1 XPI; `RANK_OUTPUT_MIN_VALUE` is 100,000,000 satoshis. |
| Ranking | Signed RANK total for a profile or post, in satoshis, returned by the RANK API. | Below `DEFAULT_RANK_THRESHOLD` (0) a post can be blurred; profile ranking is compared with `autoHideThreshold` (default -5000 XPI). |
| Vote ratio | Positive share of a profile's vote weight as a percentage (`toMinifiedPercent`). | `neutral` when ranking is 0; used for avatar badge colors and the positive vote ratio threshold. |
| Profile | A social media identity on a platform, identified by `profileId`. | Avatar badges and auto-hide checks use profile ranking and vote ratio. |
| Post | A single piece of content, identified by `postId` within its author's profile. | Post ranking, counts, and vote buttons are keyed by `profileId` and `postId`. |
| Platform | Social platform identifier from `ScriptChunkPlatformUTF8`; only `twitter` is configured today. | `PlatformConfiguration.get('twitter')` and selectors are Twitter/X specific. |
| ScriptPayload | 20-byte hex P2PKH script hash identifying the wallet's receive script. | Used as the API query parameter and as a namespace for metadata caches. |
| Instance | The per-installation extension identity stored under `local:instance:*`. It includes a mined `instanceId`, creation data, runtime ID, start time, nonce, registration flag, and authorization header. | `newInstance` mines a SHA-256 hash with four leading hexadecimal zeros. |
| Registration | The opt-in POST to `https://rank.lotusia.org/api/v1/instance/register` that sends the instance, wallet script payload, and a wallet signature. | Tracked by the `registered` storage item under key `local:instance:optin`. |
| BlockDataSig | Server challenge and client authorization scheme for the RANK API. | `WWW-Authenticate: BlockDataSig blockhash=... blockheight=...` triggers a signature over authorization data; the header is base64 of `authData:::signature`; authorization expires after 420 blocks. |
| PostMeta / ProfileMeta | Cached per-wallet metadata returned by the RANK API for a post or profile. | Stores `hasWalletUpvoted`, `hasWalletDownvoted`, vote satoshis, and for posts the upvoted and downvoted txids. |
| Seed phrase | 12-word BIP39 mnemonic that backs the wallet. | Stored in extension local storage; the UI receives wallet state without secrets unless it asks for seed phrase or signing key. |
| Signing key | Private key derived at BIP44 path 44'/10605'/0'/0/0, stored in WIF form. | Used by the background wallet to sign messages and transactions. |
| UTXO | Unspent transaction output tracked in the wallet cache under the key `<txid>_<outIdx>`. | Coinbase UTXOs require 100 confirmations before spending; mempool UTXOs use height -1. |
| Consolidation / defragment | A self-send transaction set that combines low-value UTXOs when the UTXO set would make one send exceed `WALLET_MAX_TX_SIZE` (100,000 bytes). | The popup loops `popup:needsUtxoConsolidation` and `popup:defragWallet` during initialization. |
| Split marker | The fixed last output with value -2 satoshis on the marker script appended to every send-shaped transaction. | Never a payment or UTXO; `utils/marker.ts` excludes it from receive scanning. |
| Chain anchor | The 32-byte block hash committed to signatures once the chain-anchor rule activates. | Selected per network by `networkChainAnchor` after the median-time-past gate. |
| Fork ID | The replay-protection value pinned on signatures once the fork-id rule activates. | `networkForkId` returns `CHAIN_FORK_ID` or null. |
| Median time past (MTP) | Median of the last 11 block timestamps, computed from Chronik and cached per tip. | Primary gate signal; the offline fallback uses wall clock plus a 2-hour margin. |
| Auto blur | CSS blur and reveal overlay applied to a post whose ranking is below `DEFAULT_RANK_THRESHOLD` when `autoBlurPosts` is enabled. | The focused post of a thread is never blurred. |
| Auto hide | Hiding a post from a profile whose reputation fails the profile threshold rules when `autoHideProfiles` is enabled. | Never hides the root post of a thread or content on the author's profile page, and requires a wallet downvote when `autoHideIfDownvoted` is enabled. |
| Settings | Seven persisted user preferences stored under `local:settings:*` and represented as `Setting` objects with string values. | Shared contract between the settings page and the content script. |
| Content script | The isolated-world script in `entrypoints/twitter.content` that attaches to X.com and mutates the DOM. | Matches `https://*.x.com/*` and `https://x.com/*` at `document_end`. |
| Popup | The Vue UI in `entrypoints/popup` and `components/`. | Pages: home, receive, give, settings. |
| XPI | Ticker symbol for Lotus. | Conversion helpers use 1 XPI = 1,000,000 satoshis and 6 decimal places; stored amounts are integer satoshi strings. |
