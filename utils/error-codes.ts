/**
 * Friendly lines for chronik and lotusd node reasons (DEV-646)
 *
 * A rejected broadcast or an unreachable chronik arrives at the UI as a
 * raw message string: the background message handlers answer a failed
 * cast or send with the thrown error's `message`, so the surfaces render
 * whatever the node said. The raw words are cryptic (`bad-txns-in-belowout,
 * value in (1.00) < value out (2.00)`) and never say whether anything was
 * spent.
 *
 * This module holds one mapping from the codes and patterns the nodes
 * actually send (pinned against chronik-client's own integration vectors
 * and lotusd's mempool reject vocabulary) to friendly US-English lines,
 * and one parser: `friendlyNodeReason` takes a thrown error or a message
 * string, extracts the known code, and returns the friendly line. An
 * unknown code, or no readable message at all, falls back to the neutral
 * line.
 *
 * Every line states what happened; every line for a spend states that
 * nothing was spent, which is true on every consumer today: a failed
 * broadcast or a failed craft means the transaction never reached the
 * network, so the wallet's spendable balance is unchanged. The known
 * duplicate case (`txn-already-known`, "already in block chain") says
 * "nothing new was spent", because an earlier identical broadcast may
 * have landed.
 *
 * Consumers: the rank strip's failure Details, the panel's Give error,
 * and the Give page's failure Details once DEV-643 lands. The raw reason
 * always stays available under Details; the friendly line never replaces
 * a ruled headline.
 */

/**
 * The line for a reason the mapping does not recognize, or for a failure
 * that arrived without a readable message
 */
export const NEUTRAL_NODE_REASON_LINE =
  'The network did not return a usable reason. Nothing was spent.'

/**
 * The code and pattern mapping: each key is matched, case-insensitively,
 * as a substring of the raw reason, and the first match wins. Keys are
 * lowercase because the parser lowercases the haystack, not because the
 * nodes are consistent about case.
 *
 * Grounding for the keys:
 * - chronik wraps every server error as `Failed getting <path>
 *   (<errorCode>): <msg>`, and the mempool rejects ride the `msg`
 *   (`Broadcast failed: Transaction rejected by mempool: <code>`), pinned
 *   in chronik-client's integration vectors.
 * - `bad-txns-*` and `txn-*` are lotusd's mempool reject codes (the
 *   Bitcoin ABC vocabulary); the repo's own broadcast-path comments name
 *   `bad-txns-vout-negative`.
 * - the failover proxy throws `Error connecting to known Chronik
 *   instances` when every endpoint is unresponsive.
 * - the fetch/socket families (`Failed to fetch`, `ECONNREFUSED`, and
 *   friends) are the transport shapes a proxy hop can hand the caller.
 */
export const NODE_REASON_LINES: Readonly<Record<string, string>> = {
  // lotusd mempool rejects: value and balance families
  'bad-txns-in-belowout':
    'The coins backing the transaction do not cover the amount plus the fee. Nothing was spent.',
  'bad-txns-inputs-duplicate':
    'The transaction listed the same coin twice, so the node refused it. Nothing was spent.',
  'bad-txns-vout-negative':
    'The transaction carried a negative amount, so the node refused it. Nothing was spent.',
  'min relay fee not met':
    'The fee is below the network minimum. Nothing was spent.',
  'insufficient fee': 'The fee is below the network minimum. Nothing was spent.',
  'absurdly-high-fee':
    'The fee is above the network maximum. Nothing was spent.',

  // lotusd mempool rejects: state and policy families
  'txn-mempool-conflict':
    'Another unconfirmed transaction is already spending the same coins. Nothing was spent.',
  'txn-already-known':
    'The network already has this exact transaction. Nothing new was spent.',
  'txn-already-in-mempool':
    'The network already has this exact transaction. Nothing new was spent.',
  'transaction already in block chain':
    'The network already has this exact transaction. Nothing new was spent.',
  'too-long-mempool-chain':
    'Too many earlier transactions are still unconfirmed. Try again after one confirms. Nothing was spent.',
  'bad-txns-nonstandard-inputs':
    'The node does not relay transactions of this shape. Nothing was spent.',
  'mandatory-script-verify-flag-failed':
    'The node rejected the transaction signature. Nothing was spent.',
  'non-mandatory-script-verify-flag':
    'The node rejected the transaction signature. Nothing was spent.',

  // chronik service families
  'token checks':
    'The transaction failed the token safety check, so the node refused it. Nothing was spent.',
  'error connecting to known chronik instances':
    'The Lotus network service is not answering right now. Nothing was spent.',
  'failed getting /broadcast-tx':
    'The Lotus network service refused the broadcast. Nothing was spent.',

  // transport families
  'failed to fetch':
    'The network connection failed. Nothing was spent.',
  'fetch failed': 'The network connection failed. Nothing was spent.',
  'network error': 'The network connection failed. Nothing was spent.',
  econnrefused: 'The network connection failed. Nothing was spent.',
  econnaborted: 'The network connection failed. Nothing was spent.',
  etimedout: 'The network connection failed. Nothing was spent.',
  enotfound: 'The network connection failed. Nothing was spent.',
}

/**
 * The raw text a failure carries: an Error's message, a plain string, or
 * a cross-realm error-like object's `message`. Anything else, and any
 * empty result, reduces to the empty string.
 * @param error - The thrown or returned failure
 * @returns The raw reason text, or the empty string
 */
function rawReasonText(error: unknown): string {
  if (typeof error === 'string') {
    return error
  }
  if (error instanceof Error && typeof error.message === 'string') {
    return error.message
  }
  const message = (error as { message?: unknown } | null)?.message
  return typeof message === 'string' ? message : ''
}

/**
 * The matched mapping key inside a raw reason, or null when none matches
 * @param error - The thrown or returned failure
 */
export function nodeReasonCode(error: unknown): string | null {
  const haystack = rawReasonText(error).toLowerCase()
  if (haystack === '') {
    return null
  }
  for (const code of Object.keys(NODE_REASON_LINES)) {
    if (haystack.includes(code)) {
      return code
    }
  }
  return null
}

/**
 * The friendly line for a node reason: extract the known code from the
 * thrown error or message and return its mapped line; an unknown code, or
 * no readable message, falls back to the neutral line. The raw reason is
 * never returned and never lost: consumers keep it available under
 * Details.
 * @param error - The thrown or returned failure
 * @returns The friendly US-English line
 */
export function friendlyNodeReason(error: unknown): string {
  const code = nodeReasonCode(error)
  if (code === null) {
    return NEUTRAL_NODE_REASON_LINE
  }
  return NODE_REASON_LINES[code] ?? NEUTRAL_NODE_REASON_LINE
}
