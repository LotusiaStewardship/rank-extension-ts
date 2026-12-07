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

import {
  SPLIT_MARKER_SATOSHIS,
  SPLIT_MARKER_SCRIPT_HEX,
} from 'xpi-ts/lib/bitcore'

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
 * Whether a script hex is the split marker script — the script half of the
 * marker test only. Exclusion guards must use {@link isSplitMarkerOutput},
 * which also requires the marker's -2 value: a positive-value output on
 * the marker script is a genuine payment (a pre-activation squatted
 * output) and must never be hidden from this wallet's history.
 */
export function isSplitMarkerScriptHex(
  scriptHex: string | undefined | null,
): boolean {
  return !!scriptHex && scriptHex === SPLIT_MARKER_SCRIPT_HEX
}

/**
 * Whether an output is THE split marker: the marker script AND exactly -2
 * satoshis. Chronik reports values as strings, so the value is compared
 * as a BigInt; an unparseable value never matches (a doubtful output is
 * treated as a payment, never silently hidden).
 */
export function isSplitMarkerOutput(
  outputScript: string | undefined | null,
  valueSatoshis: string | number | bigint | undefined | null,
): boolean {
  if (!isSplitMarkerScriptHex(outputScript)) return false
  if (
    valueSatoshis === undefined ||
    valueSatoshis === null ||
    valueSatoshis === ''
  )
    return false
  try {
    return BigInt(valueSatoshis) === BigInt(SPLIT_MARKER_SATOSHIS)
  } catch {
    return false
  }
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
    // The split marker (marker script AND -2 value, always the last
    // output): protocol bookkeeping, never a coin — not a payment to
    // this wallet, never a UTXO, never in a balance sum. A positive-
    // value output on the marker script is a genuine payment and is
    // never hidden by this guard.
    if (isSplitMarkerOutput(output.outputScript, output.value)) continue
    if (output.outputScript === ownScriptHex) {
      return i
    }
  }
  return null
}
