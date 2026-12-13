/**
 * The ADR 004 signing funnel for every wallet transaction (DEV-557)
 *
 * Every send, paid vote, and consolidation the wallet builds signs through
 * this one function, so the split-marker rules cannot be applied unevenly:
 *
 * - Rule 2 (chain anchor): while the chain-anchor rules are active for the
 *   network (utils/chain-anchor: the node's median time past has reached
 *   the SDK's activation instant), the network anchor constant is
 *   committed to the transaction's signatures. Before that instant the
 *   signatures stay unanchored. The anchor is signing policy, not
 *   transaction data: it is implicit in every signature and never
 *   serialized with the transaction.
 * - Replay protection: while the fork-id rules are active (the earlier,
 *   2nd Kings instant), the fork id is pinned; before that the SDK's
 *   automatic policy applies.
 * - Rule 3 (SIGHASH_ALL only): the funnel always signs with
 *   SIGHASH_ALL | SIGHASH_FORKID. While the anchor is committed, the SDK
 *   refuses SIGHASH_NONE and SIGHASH_SINGLE at sign time; because the
 *   funnel exposes no signature-hash parameter at all, no caller can
 *   request one either.
 *
 * The gate approach is the v1 patch line's (DEV-567): resolve both gates
 * per send against their own instants, never a single shared instant, and
 * take the instants from the SDK's chain constants (utils/chain-anchor).
 *
 * Reference: xpi-ts lib/bitcore (chainAnchor, forkId, SignOptions)
 * Reference: utils/chain-anchor.ts (the two gates and their instants)
 */

import { Signature } from 'xpi-ts/lib/bitcore'
import type { PrivateKey } from 'xpi-ts/lib/bitcore'
import type { Transaction } from 'xpi-ts/lib/bitcore'
import { networkChainAnchor, networkForkId } from '@/utils/chain-anchor'

/** The only signature hash type the wallet signs with (ADR 004 rule 3). */
export const WALLET_SIGHASH_TYPE =
  Signature.SIGHASH_ALL | Signature.SIGHASH_FORKID

/**
 * Resolve the ADR 004 gates for this transaction and sign it.
 *
 * Call it only on the fully shaped transaction: payout, change, and —
 * while the split-marker activation instant is reached (utils/chain-anchor,
 * `splitMarkerRequired`, resolved by the caller per send) — the split
 * marker appended last. The marker must already be the last output before
 * the first signature exists (ADR 004 rule 1).
 *
 * @param tx The unsigned transaction to gate and sign
 * @param signingKey The wallet's signing key (PrivateKey or WIF string)
 * @returns The same transaction, signed
 */
export const signWithAdr004Gates = async (
  tx: Transaction,
  signingKey: PrivateKey | string,
): Promise<Transaction> => {
  // Rule 2 of the split adoption: while the chain-anchor rule is active
  // for the network, every signature commits to the chain anchor; before
  // that the signatures stay unanchored.
  const anchor = await networkChainAnchor()
  if (anchor) {
    tx.chainAnchor(anchor)
  }
  // The replay-protection fork id rides its own (earlier) instant: pin
  // the fork id the signatures commit to while that rule is active.
  const forkId = await networkForkId()
  if (forkId !== null) {
    tx.forkId = forkId as Transaction['forkId']
  }
  tx.sign(signingKey, WALLET_SIGHASH_TYPE)
  return tx
}
