# wallet context contract

Last updated: 2026-12-15

## Responsibility

Owns the Lotus wallet inside the background service worker: seed phrase and key derivation, UTXO tracking against Chronik, transaction crafting and signing, and broadcast for sends, UTXO consolidation, and RANK votes. It also resolves the chain-anchor and fork-id protocol gates that decide which signature fields a transaction carries.

## Owns

- `entrypoints/background/modules/wallet.ts`: `WalletTools`, `WalletBuilder`, and the `WalletManager` singleton.
- `entrypoints/background/stores/wallet.ts`: `walletStore` and wallet storage types (`WalletState`, `ChainState`, `MutableWalletState`, `UIWalletState`, `WalletBalance`).
- `entrypoints/background/messaging/wallet.ts`: the typed `WalletMessaging` contract.
- `utils/chain-anchor.ts`: median-time-past gate, offline fallback, network activation checks, and chain-anchor and fork-id resolution.
- `utils/marker.ts`: split-marker detection and the first-wallet-output scan used by the mempool handler.

## Invariants

- Key material (`seedPhrase`, `xPrivkey`, `signingKey`) stays in extension local storage and inside `WalletManager`; `UIWalletState` omits it. The popup gets `seedPhrase` or `signingKey` only through explicit `popup:loadSeedPhrase` or `popup:loadSigningKey` messages.
- `WalletBuilder.buildWalletState` derives the signing key on BIP44 path 44'/10605'/0'/0/0 and stores the address as XAddress, the script payload as 20-byte hex, and the script as hex.
- Coinbase UTXOs are spendable only at `tipHeight - height >= 100`; non-coinbase UTXOs are spendable immediately.
- Every send-shaped transaction (send, vote, consolidation) ends with the split marker. Its -2 satoshi marker output is never credited to the wallet or cached as a UTXO.
- Transaction signatures commit the chain anchor only when the network gate is active, and pin `CHAIN_FORK_ID` only when the fork-id gate is active. The primary signal is MTP over the last 11 blocks from Chronik; when Chronik is unreachable the fallback uses wall clock plus a 2-hour margin, and an uncertain answer fails loud (the node rejects the send) rather than losing funds.
- Sends use a 2 satoshi per byte fee rate, `WALLET_MAX_TX_SIZE` 100,000 bytes, and at most `WALLET_MAX_TX_INPUTS` 600 inputs per consolidation transaction.
- The wallet connects to mainnet Chronik at `WALLET_CHRONIK_URL` and reconciles its UTXO cache on startup, on reconnect, and every 5 seconds when the queue is idle.

## Contracts

Exposes to the popup through `walletMessaging`: `popup:loadSigningKey`, `popup:loadSeedPhrase`, `popup:loadWalletState`, `popup:initializeWallet`, `popup:needsUtxoConsolidation`, `popup:defragWallet`, and `popup:sendLotus`. Exposes to the content script: `content-script:getScriptPayload` and `content-script:submitRankVote`. The background composition root validates the sender ID against `browser.runtime.id` before handling.

Reads wallet settings and values supplied by callers. It depends on `chronik-client` and `xpi-ts` for chain access and transaction primitives, and exposes storage items (`balance`, `scriptPayload`, `tipHeight`, `tipHash`) through `walletStore` for UI and content-script watchers.

## Open questions

- The consolidation threshold uses `RANK_OUTPUT_MIN_VALUE` (100 XPI) but its leading comment still cites an obsolete 0.01 XPI example.
- The extension calls the default mainnet network; testnet and regtest gates are reachable only through the test override hook.
- `WalletManager` is constructed at background startup and opens the popup when no wallet state exists; the initialization failure path is not surfaced as a popup message.
