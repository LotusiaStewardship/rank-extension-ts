/**
 * Pure UTXO-cache helpers for the wallet manager (DEV-557)
 *
 * The cache is keyed `${txid}_${outIdx}`; mempool outputs are cached at
 * height -1 until a `Confirmed` websocket event pins their block height.
 * Coinbase maturity follows consensus: a coinbase output spends only
 * after 100 confirmations.
 *
 * Reference: entrypoints/background/modules/wallet.ts (the cache owner)
 */

import type { OutPoint } from 'chronik-client'

/** Confirmations a coinbase output needs before the wallet spends it. */
export const COINBASE_MATURITY_CONFIRMATIONS = 100

/** The UTXO cache key for an outpoint. */
export const outpointKey = (outpoint: OutPoint): string =>
  `${outpoint.txid}_${outpoint.outIdx}`

/**
 * Split a UTXO cache key (`${txid}_${outIdx}`) back into its outpoint.
 * Keys are always written by {@link outpointKey}, so the split always
 * yields both halves.
 */
export const parseOutpointKey = (key: string): OutPoint => {
  const [txid, outIdx] = key.split('_')
  return { txid: txid!, outIdx: Number(outIdx) }
}

/**
 * Whether a coinbase output is mature at the given tip: buried under
 * {@link COINBASE_MATURITY_CONFIRMATIONS} confirmations. A coinbase
 * still in the mempool (height -1 by the cache convention) is never
 * mature, whatever the tip is; ordinary outputs never consult this.
 */
export const isCoinbaseMature = (
  tipHeight: number,
  utxoHeight: number,
): boolean => {
  if (utxoHeight < 0) {
    return false
  }
  return tipHeight - utxoHeight >= COINBASE_MATURITY_CONFIRMATIONS
}
