# Ubiquitous language

Terms shared across code, tests, ADRs, and product decisions in
`rank-extension-ts`. Protocol-wide definitions originate in
`monorepo/strategies/rank/GLOSSARY.md`; the dashboard's view of the same
vocabulary lives in `rank-dashboard/docs/UBIQUITOUS_LANGUAGE.md`. Where a
term appears in both, this file states the extension's side of it.

| Term | Meaning | Notes |
|---|---|---|
| **RANK** | Burn-to-vote curation protocol on the Lotus chain. | The extension casts RANK votes; on-chain net score is `satsPositive - satsNegative`. |
| **RNKC** | On-chain comment and reply protocol layered on RANK. | Comment data rides supplemental OP_RETURN scripts (the SDK's RNKC codec); the v1 extension does not compose RNKC itself. |
| **Burn** | Irrecoverable destruction of Lotus (`XPI`) attached to a vote transaction. | Weight of a vote; amounts are decimal satoshi strings parsed with `BigInt` (`1 XPI = 1,000,000 sats`). |
| **Lotus / XPI** | The chain's native unit and its ticker. | UI shows six decimal places; the smallest unit is the satoshi. |
| **Vote-to-Reveal (R1)** | Anti-herding rule: a visitor sees their own vote and Revealed state only after casting. | The extension is the cast side; the dashboard is the display side. |
| **Endorse / Flag (R38)** | The symmetric curation verbs, rendered as positive and negative sentiment. | In v1 code these still appear as upvote/downvote and `satsUpvoted`/`satsDownvoted`; the rebuild renames to Endorse/Flag at the surface. |
| **Sentiment** | The direction byte in a RANK OP_RETURN: positive OP_1, negative OP_0, neutral OP_16. | A neutral rank output carries value 0 and no burn. |
| **Paid vote** | A RANK output worth the minimum paid value, 100 XPI. | `RANK_OUTPUT_MIN_VALUE`; the paid output is always the first rank output of the transaction. |
| **Split marker** | The protocol bookkeeping output that closes a send-shaped transaction while the split-marker rule is active: value -2 on the marker P2PKH script, always the last output. Before activation the wallet omits it. | Never a payment, never a UTXO, excluded from balance sums (xpi-ts ADR 004). See `utils/marker.ts`, `utils/chain-anchor.ts`, and the marker characterization tests. |
| **Chain anchor** | The replay-protection constant signatures commit to while the split-marker rule is active. | Gate in `utils/chain-anchor.ts`: the node's median-time-past against the activation instants, with a wall-clock offline fallback. The MTP is chronik-served per block and stored with the wallet's chain state; the gate reads the stored value with no per-send network call. |
| **Chain state** | The wallet's stored latest block: tip height, hash, timestamp, and the node-served median-time-past. | Persisted under `local:wallet:*` and held as a RAM copy in the wallet manager; refreshed on BlockConnected and by the init/reconnect/disconnect resyncs (DEV-669). A stale value can only report INACTIVE (fail loud). |
| **Migration gate / marker** | The pre-onboarding gate for an upgraded v1 wallet: a non-empty seed phrase with `local:migration:completed` absent opens the gate, and Continue writes the marker only. | Fresh installs and onboarding completion write the marker too; the content script's vote strip and the side panel's wallet-touching surfaces gate on the same marker (DEV-670, DEV-764). v1 keys stay in place (ADR-0003). |
| **Fork id** | The replay-protection value signatures pin while that (earlier) rule is active. | Resolved independently of the chain anchor; on testnet the two instants split apart. |
| **Consolidation** | Self-send transactions that merge low-value UTXOs (at or below 100 XPI) into larger ones, chunked at 600 inputs. | Triggered from the popup's defrag action; see the consolidation characterization tests. |
| **BIP44 path** | The hardcoded derivation path `m/44'/10605'/0'/0/0`. | One address per wallet in v1; coin type 10605. Golden vectors in the characterization suite. |
| **Seed phrase** | The BIP39 mnemonic backing the wallet, 12 to 24 words. | Held in browser storage inside Wallet; never leaves the extension runtime; never rendered by Curation. |
| **Instance** | This installation of the extension, identified by a mined id. | `instanceId = sha256(runtimeId:startTime:nonce)` with four leading zero hex digits (difficulty 4 proof-of-work). |
| **BlockDataSig** | The WWW-Authenticate challenge scheme the RANK API uses to authenticate an instance. | The extension replies with a base64 Authorization payload and a 420-block freshness window; see the instance characterization tests. |
| **Connected (dashboard link)** | The dashboard state reached only through the authenticated `chrome.runtime` handshake. | Protocol v1 contract: dashboard ADR-0011 and `rank-dashboard/docs/specs/extension-protocol.md`; discovery over postMessage can never reach Connected. |
| **Gateway origin** | The dashboard's production origin, `web.lotusia.org`. | The manifest's `externally_connectable` matches it; the handshake accepts no other page. |
