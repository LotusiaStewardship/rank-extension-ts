# Wallet context contract

**Last updated:** 2026-12-17 (wallet handler migration guards, DEV-765)

## Responsibility

Wallet is the custody boundary: it derives keys from the seed phrase,
tracks the UTXO set and balances, and crafts and signs every
transaction (sends, paid votes, consolidations). Nothing outside Wallet
sees key material or signs anything.

## Owns

- **Key derivation (`WalletBuilder`):** BIP39 mnemonic validation, the
  hardcoded BIP44 path `m/44'/10605'/0'/0/0`, the signing key, the
  p2pkh script. Golden vectors pinned in
  `__tests__/characterization-bip44.test.ts`.
- **UTXO state:** the cache keyed `${txid}_${index}`, balance
  (total and spendable, derived from the cache; coinbase maturity at
  100 confirmations, and a mempool coinbase is never mature),
  reconciliation against chronik, and the split-marker exclusion rules
  (`utils/marker.ts`, pinned in `__tests__/marker.test.ts`).
- **Transaction crafting:** send shape and fee/change semantics,
  paid-vote transactions (first output carries
  `RANK_OUTPUT_MIN_VALUE`), and consolidation chunking. All pinned in
  `__tests__/characterization-send.test.ts`,
  `__tests__/characterization-rank-opreturn.test.ts`, and
  `__tests__/characterization-consolidation.test.ts`.
- **Signing (`modules/wallet-signing.ts`):** every send, vote, and
  consolidation signs through one ADR 004 funnel: the chain anchor and
  fork id gates are resolved per send against their own instants
  (`utils/chain-anchor.ts`, pinned in `__tests__/chain-anchor.test.ts`),
  and signatures are `SIGHASH_ALL | SIGHASH_FORKID` only, with
  NONE and SINGLE refused by the SDK while the anchor is committed
  (structurally pinned in `__tests__/wallet-v2-signing.test.ts`).
- **Chain state (DEV-669):** the stored latest block (tip height, hash,
  timestamp, and chronik's node-served median-time-past), persisted
  under `local:wallet:*` and held as a RAM copy in the wallet manager.
  The copy refreshes on every BlockConnected (one REST fetch per event),
  at init, and on websocket reconnect, supervisor-forced reopen, or block
  disconnect (a REST resync against the tip). The chain-anchor gate reads the RAM copy, so a send
  resolves the gate with no network round-trip; a stale stored value can
  only report INACTIVE, and the wall-clock fallback with the 2-hour
  margin applies only while no block state exists at all. Pinned in
  `__tests__/wallet-v2-chain-state.test.ts`.
- **Runtime subsystems (v2 rebuild, DEV-557):** the serialized event
  queue (`modules/wallet-queue.ts`; every websocket event, popup
  operation, and periodic reconciliation runs strictly one at a time),
  UTXO-cache helpers (`modules/wallet-utxo.ts`), and the websocket
  keep-alive supervisor (`modules/wallet-lifecycle.ts`).
- **Persistence:** wallet state in `chrome.storage.local` via the
  background stores (key storage parity, ADR-0003). The v1-to-v2 migration
  marker `local:migration:completed` is the one new key; the migration
  screen and lifecycle detection only read the v1 keys, never rewrite or
  delete them, the content script gates its vote strip on the marker, the
  side panel gates its shell and wallet-touching pages on the marker, and
  the background refuses key reveal, send, and consolidation calls while
  the gate is pending. The restore handler stays open for the popup
  recovery path when a marker write fails, and the wallet state read is
  documented exempt.

## Invariants

1. **Keys never leave Wallet.** The seed phrase, xprv, and WIF are used
   inside the background runtime only; Curation and Protocol receive
   signed results, never material.
2. **One address in v1.** Derivation is fixed at address index 0; a
   future multi-address wallet is a reviewed change to the pinned
   vectors, not a cleanup.
3. **The split marker closes every send-shaped transaction while the
   split-marker rule is active.** Before activation the wallet omits it,
   because the node rejects the -2 output; once active it is the last
   output. Its -2 value is never a payment and never enters a balance.
4. **Amounts crossing the boundary are decimal satoshi strings**, parsed
   with `BigInt`. Inside crafting, numbers are used only where the SDK
   requires them.
5. **Storage stays at v1 parity for v2.0** (ADR-0003); hardening is
   DEV-561, out of scope here.
6. **Characterization first.** A pinned vector that changes under a
   wallet PR means the protocol or custody behavior changed; that is a
   reviewed decision, never a test update to make a build pass.

## Contracts

### Requires (upstream)

- **`xpi-ts` (pinned release):** `Mnemonic`, `HDPrivateKey`, `Transaction`
  (split marker, chain anchor, fork id), lokad RANK codec, chain
  constants. Never re-implemented here.
- **chronik:** tips and blocks (the node-served median-time-past rides
  the per-block fetch), UTXO queries, broadcast, websocket events.

### Exposes (downstream)

- **To Curation:** wallet state for display (address, script, balances,
  tip), and vote/send/defrag intents accepted from the background
  messaging surface.
- **To Protocol:** nothing that identifies keys; instance registration
  reads only the mined instance identity.

## Open questions

The v1 sharp edges pinned as characterization values were decided in the
W2 rebuild (DEV-557), each recorded at its site in
`entrypoints/background/modules/wallet.ts`:

- **Carried in Wallet (on-chain byte compatibility):** silent profileId
  lowercasing, and the variable-length twitter postId the SDK decoder
  cannot read back. Both change on-chain bytes the dashboard indexer and
  explorer parse; fixing either is a protocol decision owned with the
  indexer, not a wallet-wave cleanup.
- **Carried in Wallet (decision recorded, DEV-559):** the
  `needsUtxoConsolidation` trigger can never fire, and the W4 popup
  rebuild keeps it unwired on purpose. Consolidation is user-invoked
  through the Settings page's "Consolidate wallet" affordance, which
  drives `popup:defragWallet`; deciding when a wallet SHOULD be told it
  needs consolidation stays open for a future wave.
- **Fixed outside Wallet (DEV-559):** the Authorization builder/parser
  base64 mismatch and the 10-digit blockheight truncation lived in the
  instance module (`modules/instance.ts`), outside the wallet boundary;
  the W4 wave fixed both with the wire form unchanged.
