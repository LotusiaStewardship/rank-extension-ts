# Wallet context contract

**Last updated:** 2026-12-12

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
  (total and spendable, coinbase maturity at 100 confirmations),
  reconciliation against chronik, and the split-marker exclusion rules
  (`utils/marker.ts`, pinned in `__tests__/marker.test.ts`).
- **Transaction crafting:** send shape and fee/change semantics,
  paid-vote transactions (first output carries
  `RANK_OUTPUT_MIN_VALUE`), and consolidation chunking. All pinned in
  `__tests__/characterization-send.test.ts`,
  `__tests__/characterization-rank-opreturn.test.ts`, and
  `__tests__/characterization-consolidation.test.ts`.
- **Signing gates (`utils/chain-anchor.ts`):** the chain anchor and
  fork id resolved against the node's median-time-past, with the
  wall-clock offline fallback and the regtest/test override hooks
  (pinned in `__tests__/chain-anchor.test.ts`).
- **Persistence:** wallet state in `chrome.storage.local` via the
  background stores (key storage parity, ADR-0003).

## Invariants

1. **Keys never leave Wallet.** The seed phrase, xprv, and WIF are used
   inside the background runtime only; Curation and Protocol receive
   signed results, never material.
2. **One address in v1.** Derivation is fixed at address index 0; a
   future multi-address wallet is a reviewed change to the pinned
   vectors, not a cleanup.
3. **The split marker closes every send-shaped transaction.** Its -2
   value is never a payment and never enters a balance.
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
- **chronik:** tips, blocks, UTXO queries, broadcast, websocket events.

### Exposes (downstream)

- **To Curation:** wallet state for display (address, script, balances,
  tip), and vote/send/defrag intents accepted from the background
  messaging surface.
- **To Protocol:** nothing that identifies keys; instance registration
  reads only the mined instance identity.

## Open questions

None active. The known sharp edges are recorded as pinned
characterization values (silent profileId lowercasing, variable-length
twitter postId vs the SDK decoder, consolidation trigger never firing)
and return with the W2 wallet rebuild.
