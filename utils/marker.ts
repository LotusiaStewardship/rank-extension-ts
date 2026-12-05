/**
 * ADR 004 split-marker exclusion helpers
 *
 * The marker output (value -2 on the split marker script, always the last
 * output of a transaction) is protocol bookkeeping, never a coin: it is
 * not a payment to this wallet and never a UTXO, so the ws decode path
 * skips it explicitly.
 *
 * Extracted verbatim from the background wallet module's mempool-added
 * handler so it can be unit tested outside the extension runtime. Behavior
 * is identical to the in-handler version.
 *
 * Reference: xpi-ts lib/bitcore/transaction/output.ts (SPLIT_MARKER_*)
 */

import { SPLIT_MARKER_SCRIPT_HEX } from 'xpi-ts/lib/bitcore'

/** A chronik-shaped transaction output (the fields the decode path uses). */
export interface ChronikTxOutputLike {
  outputScript?: string
  value?: string
}

/** A chronik-shaped transaction payload. */
export interface ChronikTxLike {
  txid: string
  outputs: ChronikTxOutputLike[]
}

/**
 * Whether a script hex is the ADR 004 split marker script.
 *
 * The marker output is never a coin: not a payment to this wallet, never
 * a UTXO, never in a balance sum.
 */
export function isSplitMarkerScriptHex(
  scriptHex: string | undefined | null,
): boolean {
  return !!scriptHex && scriptHex === SPLIT_MARKER_SCRIPT_HEX
}

/**
 * Scan a chronik-shaped transaction for the first output that pays to the
 * wallet's script hex, the way the ws mempool-added handler does:
 * outputs whose outpoint is already cached are skipped (via `hasOutpoint`),
 * split-marker outputs are skipped (never a payment), and the FIRST
 * matching output wins. Returns the matching output index or `null`.
 */
export function firstWalletReceiveIndex(
  tx: ChronikTxLike,
  ownScriptHex: string,
  hasOutpoint: (outIdx: number) => boolean = () => false,
): number | null {
  for (let i = 0; i < tx.outputs.length; i++) {
    if (hasOutpoint(i)) continue
    // `i` is indexed inside the `tx.outputs.length` loop bound
    const output = tx.outputs[i]!
    // ADR 004 split marker (value -2 on the split marker script, always
    // the last output): protocol bookkeeping, never a coin — not a
    // payment to this wallet, never a UTXO, never in a balance sum.
    if (isSplitMarkerScriptHex(output.outputScript)) continue
    if (output.outputScript === ownScriptHex) {
      return i
    }
  }
  return null
}
