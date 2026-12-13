/**
 * Characterization: UTXO consolidation chunking (DEV-556)
 *
 * Pins how v1 defragments the wallet: it gathers every SPENDABLE UTXO
 * whose value is at or below RANK_OUTPUT_MIN_VALUE (100 XPI), splits them
 * into chunks of at most WALLET_MAX_TX_INPUTS (600), and for each chunk
 * builds a self-send whose output value is totalValue minus a 2 sat/byte
 * estimate over the chunk shape (marker included). A chunk whose total
 * cannot cover its own fee is skipped silently; above-threshold and
 * immature coinbase UTXOs are never gathered; the split marker closes
 * every chunk; each chunk is verified before broadcast.
 *
 * DEV-557: the chunk's split marker (and its dummy in the fee estimate)
 * rides the activation gate, resolved per chunk. The pins that assert
 * the marker set the gate ACTIVE explicitly.
 *
 * Reference: entrypoints/background/modules/wallet.ts (consolidateUtxos)
 */

import { describe, it, expect, afterEach } from 'vitest'
import { Transaction } from 'xpi-ts/lib/bitcore'
import { helper, managerWithUtxos } from './helpers/wallet-fixture'
import type { WalletManager } from '@/entrypoints/background/modules/wallet'
import { setChainAnchorGateOverride } from '@/utils/chain-anchor'
import {
  RANK_OUTPUT_MIN_VALUE,
  WALLET_MAX_TX_INPUTS,
} from '@/utils/constants'

interface BroadcastRecord {
  inputs: number
  outputValues: number[]
}

type Consolidate = () => Promise<{
  txids: string[]
  spentInputs: Array<{ txid: string; outIdx: number }>
}>

/** Wire a fake chronik that parses each broadcast and records its shape. */
function recordBroadcasts(wm: WalletManager): BroadcastRecord[] {
  const records: BroadcastRecord[] = []
  ;(wm as unknown as { chronik: unknown }).chronik = {
    broadcastTx: async (txBuf: Buffer) => {
      const tx = new Transaction(
        txBuf as unknown as ConstructorParameters<typeof Transaction>[0],
      )
      records.push({
        inputs: tx.inputs.length,
        outputValues: tx.outputs.map(o => o.satoshis),
      })
      return { txid: `broadcast-${records.length}` }
    },
  }
  return records
}

afterEach(() => {
  setChainAnchorGateOverride(null)
})

describe('consolidation constants', () => {
  it('chunks cap at 600 inputs and the low-value threshold is 100 XPI', () => {
    expect(WALLET_MAX_TX_INPUTS).toBe(600)
    expect(RANK_OUTPUT_MIN_VALUE).toBe(100_000_000)
  })
})

describe('consolidateUtxos chunking', () => {
  // Signing and verifying a 600-input transaction takes real CPU time;
  // this is the one test the five-second default cannot hold.
  it('601 low-value UTXOs consolidate into two chunks of 600 and 1', { timeout: 120_000 }, async () => {
    // Post-activation window: the pinned output sums end with the chunk
    // marker, and the chunk fee estimate includes the dummy marker. The
    // override flips after the fixture (which pins it inactive).
    const { wm } = managerWithUtxos(
      Array.from({ length: 601 }, () => ({ value: '500' })),
    )
    setChainAnchorGateOverride({ active: true, network: 'regtest' })
    const records = recordBroadcasts(wm)
    const consolidate = helper<Consolidate>(wm, 'consolidateUtxos')
    const { txids, spentInputs } = await consolidate()
    expect(records.length).toBe(2)
    expect(records[0]!.inputs).toBe(600)
    expect(records[1]!.inputs).toBe(1)
    // Each chunk closes with the split marker; the self-send absorbs the
    // chunk's own fee (500*600 = 300000 in, 122240 back, fee 177760).
    expect(records[0]!.outputValues).toEqual([122_240, -2])
    expect(records[1]!.outputValues).toEqual([48, -2])
    expect(txids).toEqual(['broadcast-1', 'broadcast-2'])
    expect(spentInputs.length).toBe(601)
  })

  it('a chunk whose total cannot cover its fee is skipped silently', async () => {
    const { wm } = managerWithUtxos([{ value: '10' }])
    const records = recordBroadcasts(wm)
    const consolidate = helper<Consolidate>(wm, 'consolidateUtxos')
    const { txids, spentInputs } = await consolidate()
    expect(records.length).toBe(0)
    expect(txids).toEqual([])
    expect(spentInputs).toEqual([])
  })

  it('UTXOs above the threshold are never gathered', async () => {
    const { wm } = managerWithUtxos([
      { value: String(RANK_OUTPUT_MIN_VALUE + 1) },
    ])
    const records = recordBroadcasts(wm)
    const consolidate = helper<Consolidate>(wm, 'consolidateUtxos')
    const { txids } = await consolidate()
    expect(records.length).toBe(0)
    expect(txids).toEqual([])
  })

  it('an empty UTXO cache consolidates to nothing', async () => {
    const { wm } = managerWithUtxos([])
    const consolidate = helper<Consolidate>(wm, 'consolidateUtxos')
    expect(await consolidate()).toEqual({ txids: [], spentInputs: [] })
  })

  it('mixed caches: high-value and immature coinbase UTXOs are excluded from the chunk', async () => {
    // Post-activation window (the pinned output sum ends with the marker).
    const { wm } = managerWithUtxos([
      { value: '500' },
      { value: '400' },
      { value: String(RANK_OUTPUT_MIN_VALUE + 5) },
      { value: '300', isCoinbase: true, height: 140 },
    ])
    setChainAnchorGateOverride({ active: true, network: 'regtest' })
    const records = recordBroadcasts(wm)
    const consolidate = helper<Consolidate>(wm, 'consolidateUtxos')
    const { txids, spentInputs } = await consolidate()
    // Only the two sub-threshold, mature, non-coinbase UTXOs enter.
    expect(records.length).toBe(1)
    expect(records[0]!.inputs).toBe(2)
    expect(records[0]!.outputValues).toEqual([152, -2])
    expect(txids).toEqual(['broadcast-1'])
    expect(spentInputs.length).toBe(2)
  })
})
