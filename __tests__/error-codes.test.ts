/**
 * Friendly node reasons: the code-to-line mapping and the parser (DEV-646)
 *
 * `utils/error-codes` is the one module that reduces a node's cryptic
 * words to a friendly line: chronik's wrapped broadcast errors, lotusd's
 * mempool reject codes, the failover proxy's exhaustion error, and the
 * transport shapes. These tests pin one representative per mapping
 * family against the real message shapes the sources send, the
 * extraction of the code from a wrapped error, the unknown-code fallback
 * to the neutral line, and the two invariants every line must carry: a
 * spend line says nothing was spent, and no line carries an em dash.
 *
 * Reference: utils/error-codes.ts
 */

import { describe, it, expect } from 'vitest'
import {
  NEUTRAL_NODE_REASON_LINE,
  NODE_REASON_LINES,
  friendlyNodeReason,
  nodeReasonCode,
} from '@/utils/error-codes'

/** The belowout reject exactly as chronik wraps it from lotusd */
const CHRONIK_BELOWOUT =
  'Failed getting /broadcast-tx (): 400: Broadcast failed: Transaction rejected by mempool: bad-txns-in-belowout, value in (25000000.00) < value out (49999999600.00)'
/** The mempool-conflict reject, chronik's own integration-vector shape */
const CHRONIK_CONFLICT =
  'Failed getting /broadcast-tx (): 400: Broadcast failed: Transaction rejected by mempool: txn-mempool-conflict'
/** The token-burn guard reject, with the txid chronik prefixes */
const CHRONIK_TOKEN_CHECKS =
  'Failed getting /broadcast-tx (): 400: Tx 1a3fa6b5 failed token checks: Unexpected burn: Burns 1 base tokens.'

describe('friendlyNodeReason (lotusd mempool reject families)', () => {
  it('reads the belowout reject out of the chronik-wrapped broadcast error', () => {
    expect(friendlyNodeReason(new Error(CHRONIK_BELOWOUT))).toBe(
      'The coins backing the transaction do not cover the amount plus the fee. Nothing was spent.',
    )
  })

  it('reads the duplicate-input reject', () => {
    expect(friendlyNodeReason('bad-txns-inputs-duplicate')).toBe(
      'The transaction listed the same coin twice, so the node refused it. Nothing was spent.',
    )
  })

  it('reads the negative-output reject the broadcast path guards against', () => {
    expect(friendlyNodeReason('bad-txns-vout-negative')).toBe(
      'The transaction carried a negative amount, so the node refused it. Nothing was spent.',
    )
  })

  it('reads the relay-fee reject in the reject-code shape the strip carries', () => {
    expect(friendlyNodeReason('reject: min relay fee not met (code 66)')).toBe(
      'The fee is below the network minimum. Nothing was spent.',
    )
  })

  it('reads the insufficient-fee phrasing', () => {
    expect(friendlyNodeReason('insufficient fee')).toBe(
      'The fee is below the network minimum. Nothing was spent.',
    )
  })

  it('reads the absurd-fee reject', () => {
    expect(friendlyNodeReason('absurdly-high-fee')).toBe(
      'The fee is above the network maximum. Nothing was spent.',
    )
  })

  it('reads the mempool-conflict reject', () => {
    expect(friendlyNodeReason(new Error(CHRONIK_CONFLICT))).toBe(
      'Another unconfirmed transaction is already spending the same coins. Nothing was spent.',
    )
  })

  it('reads the already-known duplicate in all three shapes', () => {
    const line = 'The network already has this exact transaction. Nothing new was spent.'
    expect(friendlyNodeReason('txn-already-known')).toBe(line)
    expect(friendlyNodeReason('txn-already-in-mempool')).toBe(line)
    expect(friendlyNodeReason('Broadcast failed: Transaction already in block chain')).toBe(line)
  })

  it('reads the unconfirmed-chain-length reject', () => {
    expect(friendlyNodeReason('too-long-mempool-chain, chain length 26')).toBe(
      'Too many earlier transactions are still unconfirmed. Try again after one confirms. Nothing was spent.',
    )
  })

  it('reads the nonstandard-inputs reject', () => {
    expect(friendlyNodeReason('bad-txns-nonstandard-inputs')).toBe(
      'The node does not relay transactions of this shape. Nothing was spent.',
    )
  })

  it('reads the signature rejects', () => {
    const line =
      'The node rejected the transaction signature. Nothing was spent.'
    expect(friendlyNodeReason('mandatory-script-verify-flag-failed (...)')).toBe(line)
    expect(friendlyNodeReason('non-mandatory-script-verify-flag (...)')).toBe(line)
  })
})

describe('friendlyNodeReason (chronik service and transport families)', () => {
  it('reads the token safety check reject', () => {
    expect(friendlyNodeReason(CHRONIK_TOKEN_CHECKS)).toBe(
      'The transaction failed the token safety check, so the node refused it. Nothing was spent.',
    )
  })

  it('reads the failover proxy exhaustion error', () => {
    expect(
      friendlyNodeReason(new Error('Error connecting to known Chronik instances')),
    ).toBe('The Lotus network service is not answering right now. Nothing was spent.')
  })

  it('reads an unrecognized broadcast rejection as a service refusal', () => {
    expect(friendlyNodeReason(CHRONIK_BELOWOUT.replace('bad-txns-in-belowout', 'bad-txns-unknown-code'))).toBe(
      'The Lotus network service refused the broadcast. Nothing was spent.',
    )
  })

  it('reads the transport shapes a proxy hop can hand the caller', () => {
    const line = 'The network connection failed. Nothing was spent.'
    expect(friendlyNodeReason('Failed to fetch')).toBe(line)
    expect(friendlyNodeReason('fetch failed')).toBe(line)
    expect(friendlyNodeReason({ message: 'connect ECONNREFUSED 1.2.3.4:443' })).toBe(line)
    expect(friendlyNodeReason('getaddrinfo ENOTFOUND chronik.example')).toBe(line)
    expect(friendlyNodeReason(new Error('network error'))).toBe(line)
  })
})

describe('friendlyNodeReason (extraction and the unknown-code fallback)', () => {
  it('accepts a plain string, an Error, and a cross-realm error-like object', () => {
    const line = 'Another unconfirmed transaction is already spending the same coins. Nothing was spent.'
    expect(friendlyNodeReason('txn-mempool-conflict')).toBe(line)
    expect(friendlyNodeReason(new Error('txn-mempool-conflict'))).toBe(line)
    expect(friendlyNodeReason({ message: 'txn-mempool-conflict' })).toBe(line)
  })

  it('falls back to the neutral line for an unknown code', () => {
    expect(friendlyNodeReason('reject: txn-mempool-reorg-unknown')).toBe(
      NEUTRAL_NODE_REASON_LINE,
    )
    expect(friendlyNodeReason(new Error('the queue refused the work'))).toBe(
      NEUTRAL_NODE_REASON_LINE,
    )
  })

  it('falls back to the neutral line when no readable message arrives', () => {
    expect(friendlyNodeReason('')).toBe(NEUTRAL_NODE_REASON_LINE)
    expect(friendlyNodeReason(undefined)).toBe(NEUTRAL_NODE_REASON_LINE)
    expect(friendlyNodeReason(null)).toBe(NEUTRAL_NODE_REASON_LINE)
    expect(friendlyNodeReason({ code: 66 })).toBe(NEUTRAL_NODE_REASON_LINE)
    expect(friendlyNodeReason(42)).toBe(NEUTRAL_NODE_REASON_LINE)
  })

  it('is case-insensitive against node casing', () => {
    expect(friendlyNodeReason('Error connecting to known Chronik instances')).toBe(
      'The Lotus network service is not answering right now. Nothing was spent.',
    )
  })

  it('reports the matched code, and null for none', () => {
    expect(nodeReasonCode(CHRONIK_CONFLICT)).toBe('txn-mempool-conflict')
    expect(nodeReasonCode('nothing known')).toBeNull()
    expect(nodeReasonCode('')).toBeNull()
    expect(nodeReasonCode(undefined)).toBeNull()
  })
})

describe('the mapping invariants (every entry, not a sample)', () => {
  it('maps every entry back to its own line when the key arrives alone', () => {
    for (const [code, line] of Object.entries(NODE_REASON_LINES)) {
      expect(friendlyNodeReason(code)).toBe(line)
    }
  })

  it('carries the spend assurance on every line, and never an em dash', () => {
    const lines = [...Object.values(NODE_REASON_LINES), NEUTRAL_NODE_REASON_LINE]
    for (const line of lines) {
      expect(line.endsWith('Nothing was spent.') || line.endsWith('Nothing new was spent.')).toBe(true)
      expect(line.includes('\u2014')).toBe(false)
    }
  })
})
