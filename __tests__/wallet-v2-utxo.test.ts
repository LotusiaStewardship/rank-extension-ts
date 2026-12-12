/**
 * UTXO-cache helpers of the rebuilt wallet (DEV-557)
 *
 * Pins coinbase maturity exactly as consensus requires: 100
 * confirmations, boundary included; a coinbase still in the mempool
 * (cache height -1) is never mature. That last case is the rebuild's fix
 * of a v1 arithmetic hole, where `tip - (-1)` counted a mempool coinbase
 * as mature at tip 99 and up. Ordinary outputs are always spendable and
 * never consult maturity.
 *
 * Reference: entrypoints/background/modules/wallet-utxo.ts
 */

import { describe, it, expect } from 'vitest'
import {
  COINBASE_MATURITY_CONFIRMATIONS,
  isCoinbaseMature,
  outpointKey,
  parseOutpointKey,
} from '@/entrypoints/background/modules/wallet-utxo'

describe('COINBASE_MATURITY_CONFIRMATIONS', () => {
  it('is the consensus value 100', () => {
    expect(COINBASE_MATURITY_CONFIRMATIONS).toBe(100)
  })
})

describe('isCoinbaseMature', () => {
  it('is mature at exactly 100 confirmations (boundary included)', () => {
    expect(isCoinbaseMature(140, 40)).toBe(true)
  })

  it('is immature at 99 confirmations', () => {
    expect(isCoinbaseMature(139, 40)).toBe(false)
  })

  it('matches the characterization fixtures (tip 150)', () => {
    // The parity fixtures: height 40 (110 conf) spendable, height 140
    // (10 conf) not
    expect(isCoinbaseMature(150, 40)).toBe(true)
    expect(isCoinbaseMature(150, 140)).toBe(false)
  })

  it('a mempool coinbase (height -1) is never mature, whatever the tip', () => {
    // v1 hole: tip - (-1) = tip + 1 reached 100 at tip 99, so a coinbase
    // with no block height at all was spendable on a 99-height chain
    expect(isCoinbaseMature(150, -1)).toBe(false)
    expect(isCoinbaseMature(100_000, -1)).toBe(false)
  })

  it('a tip equal to the utxo height means zero confirmations', () => {
    expect(isCoinbaseMature(150, 150)).toBe(false)
  })
})

describe('outpoint keys', () => {
  it('formats as `${txid}_${outIdx}` (the v1 cache key convention)', () => {
    expect(outpointKey({ txid: 'ab'.repeat(32), outIdx: 3 })).toBe(
      `${'ab'.repeat(32)}_3`,
    )
  })

  it('round-trips through parseOutpointKey', () => {
    const outpoint = { txid: 'cd'.repeat(32), outIdx: 11 }
    expect(parseOutpointKey(outpointKey(outpoint))).toEqual(outpoint)
  })
})
