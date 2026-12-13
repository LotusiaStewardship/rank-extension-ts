/**
 * The split-marker gate on the wallet funnel (DEV-557)
 *
 * The split marker rides its own activation instant, resolved per send
 * from the SDK's per-network constants (utils/chain-anchor,
 * splitMarkerRequired): before the instant a node rejects the -2 marker
 * output (bad-txns-vout-negative, observed live 2026-12-12), so the
 * pre-activation shapes carry no marker and every output is non-negative;
 * from the instant on the marker is present, last, excluded from value
 * sums, and recognized by the marker-hidden-from-history decode path.
 *
 * The boundary is crossed with a frozen clock: the gate's median-time-
 * past signal decides from synthetic block timestamps, so the wall clock
 * never matters here and the suite cannot start failing at the real
 * activation boundary.
 *
 * Reference: entrypoints/background/modules/wallet.ts (craftRankTx,
 * buildSendTxShape, craftSendTx, consolidateUtxos)
 * Reference: utils/chain-anchor.ts (splitMarkerRequired), utils/marker.ts
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import {
  MAINNET_CHAIN_ANCHOR_HEX,
  SPLIT_MARKER_ACTIVATION_TIME,
  SPLIT_MARKER_SCRIPT_HEX,
  TESTNET_SPLIT_MARKER_ACTIVATION_TIME,
  Transaction,
} from 'xpi-ts/lib/bitcore'
import {
  firstWalletReceiveIndex,
  isSplitMarkerOutput,
} from '@/utils/marker'
import {
  resetChainAnchorMtpCache,
  setChainAnchorGateOverride,
  setChainAnchorTipProvider,
  splitMarkerRequired,
  type ChainAnchorTipProvider,
} from '@/utils/chain-anchor'
import { helper, managerWithUtxos, sumOutputs } from './helpers/wallet-fixture'
import { RANK_OUTPUT_MIN_VALUE } from '@/utils/constants'

type SendTx = import('xpi-ts/lib/bitcore').Transaction
type SendHelper = (
  outAddress: string,
  outValue: number,
) => Promise<[SendTx, Array<{ txid: string; outIdx: number }>]>
type ShapeHelper = (
  outAddress: string,
  outValue: number,
  includeSplitMarker: boolean,
) => [SendTx, Array<{ txid: string; outIdx: number }>]
type RankHelper = (
  ranks: Array<Record<string, unknown>>,
  voteAmountXPI: string,
) => Promise<[SendTx, Array<{ txid: string; outIdx: number }>]>
type Consolidate = () => Promise<{
  txids: string[]
  spentInputs: Array<{ txid: string; outIdx: number }>
}>

/** The wallet's own script hex (change outputs pay to it). */
function ownScriptHex(wm: unknown): string {
  return (wm as { wallet: { script: { toHex(): string } } }).wallet.script.toHex()
}

/** The tx's marker outputs: script AND -2 value, the decode path's test. */
function markerOutputs(tx: SendTx): Array<{ satoshis: number }> {
  return tx.outputs.filter(
    output =>
      output.script.toHex() === SPLIT_MARKER_SCRIPT_HEX &&
      output.satoshis === -2,
  )
}

/** A fake chronik serving one fixed tip (the gate's whole tip surface). */
function tipWithMtp(mtp: number, height = 1_500_000): ChainAnchorTipProvider {
  const timestamps = [
    mtp - 5, mtp - 4, mtp - 3, mtp - 2, mtp - 1,
    mtp, mtp + 1, mtp + 2, mtp + 3, mtp + 4, mtp + 5,
  ]
  return {
    async blockchainInfo() {
      return { tipHash: `tip-${mtp}`, tipHeight: height }
    },
    async blocks(startHeight: number, endHeight: number) {
      expect(endHeight).toBe(height)
      expect(startHeight).toBe(Math.max(0, height - 10))
      const span = endHeight - startHeight + 1
      return timestamps.slice(0, span).map(timestamp => ({
        timestamp: String(timestamp),
      }))
    },
  }
}

/** Wire a fake chronik that parses each broadcast and records its shape. */
function recordBroadcasts(wm: unknown): Array<{
  inputs: number
  outputValues: number[]
}> {
  const records: Array<{ inputs: number; outputValues: number[] }> = []
  ;(wm as { chronik: unknown }).chronik = {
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

/** The mainnet anchor as the SDK stores it (internal byte order). */
const MAINNET_CHAIN_ANCHOR_INTERNAL = Buffer.from(
  MAINNET_CHAIN_ANCHOR_HEX,
  'hex',
).reverse()

beforeEach(() => {
  resetChainAnchorMtpCache()
})

afterEach(() => {
  setChainAnchorGateOverride(null)
  setChainAnchorTipProvider(null)
})

// ─── The gate helper itself ─────────────────────────────────────────────

describe('splitMarkerRequired', () => {
  it('flips exactly at the split-marker instant on the MTP signal, with a frozen clock', async () => {
    // Wall clock pinned a day BEFORE the instant (inside the offline
    // fallback margin): the MTP signal decides, the clock is irrelevant.
    const frozenNow = TESTNET_SPLIT_MARKER_ACTIVATION_TIME - 24 * 60 * 60
    setChainAnchorTipProvider(
      tipWithMtp(TESTNET_SPLIT_MARKER_ACTIVATION_TIME - 1),
    )
    expect(await splitMarkerRequired('testnet', frozenNow)).toBe(false)
    setChainAnchorTipProvider(tipWithMtp(TESTNET_SPLIT_MARKER_ACTIVATION_TIME))
    resetChainAnchorMtpCache()
    expect(await splitMarkerRequired('testnet', frozenNow)).toBe(true)
  })

  it('offline fallback: wall clock crosses the instant only past the 2-hour margin', async () => {
    setChainAnchorTipProvider(null)
    expect(
      await splitMarkerRequired(
        'mainnet',
        SPLIT_MARKER_ACTIVATION_TIME + 2 * 60 * 60 - 1,
      ),
    ).toBe(false)
    expect(
      await splitMarkerRequired(
        'mainnet',
        SPLIT_MARKER_ACTIVATION_TIME + 2 * 60 * 60,
      ),
    ).toBe(true)
  })

  it('mirrors the chain-anchor gate states: regtest active by default, override wins', async () => {
    // regtest rides its per-node activation flags
    expect(await splitMarkerRequired('regtest', 0)).toBe(true)
    // the override pins the pre-activation window even on regtest
    setChainAnchorGateOverride({ active: false, network: 'regtest' })
    expect(await splitMarkerRequired('regtest', 0)).toBe(false)
    setChainAnchorGateOverride({ active: true, network: 'regtest' })
    expect(await splitMarkerRequired('regtest', 0)).toBe(true)
  })
})

// ─── Pre-activation window: no marker, every output non-negative ───────

describe('pre-activation window (gate inactive)', () => {
  it('craftSendTx builds a valid marker-less send with no negative output', async () => {
    // managerWithUtxos pins the override { active: false, regtest }
    const { wm, recipient } = managerWithUtxos([{ value: '2000000' }])
    const craftSendTx = helper<SendHelper>(wm, 'craftSendTx')
    const [tx] = await craftSendTx(recipient, 1_000_000)
    expect(markerOutputs(tx)).toEqual([])
    expect(tx.outputs.length).toBe(2)
    expect(tx.outputs.every(o => o.satoshis >= 0)).toBe(true)
    expect(tx.verify()).toBe(true)
    expect(tx.getChainAnchor()).toBeNull()
    expect(tx.forkId).toBe('auto')
  })

  it('craftRankTx builds a valid marker-less vote with no negative output', async () => {
    const { wm } = managerWithUtxos([{ value: '200000000' }])
    const craftRankTx = helper<RankHelper>(wm, 'craftRankTx')
    const [tx] = await craftRankTx(
      [{ sentiment: 'positive', platform: 'twitter', profileId: 'alice' }],
      '1000000',
    )
    expect(markerOutputs(tx)).toEqual([])
    expect(tx.outputs.every(o => o.satoshis >= 0)).toBe(true)
    expect(tx.verify()).toBe(true)
  })

  it('buildSendTxShape with includeSplitMarker=false ends at change', () => {
    const { wm, recipient } = managerWithUtxos([{ value: '2000000' }])
    const build = helper<ShapeHelper>(wm, 'buildSendTxShape')
    const [tx] = build(recipient, 1_000_000, false)
    expect(markerOutputs(tx)).toEqual([])
    expect(tx.outputs.every(o => o.satoshis >= 0)).toBe(true)
  })

  it('consolidateUtxos broadcasts chunks without a marker output', async () => {
    const { wm } = managerWithUtxos([{ value: '500' }, { value: '400' }])
    const records = recordBroadcasts(wm)
    const consolidate = helper<Consolidate>(wm, 'consolidateUtxos')
    const { txids } = await consolidate()
    expect(txids.length).toBe(1)
    expect(records[0]!.inputs).toBe(2)
    expect(records[0]!.outputValues.every(value => value >= 0)).toBe(true)
  })
})

// ─── Post-activation window: marker present, last, excluded from sums ──

describe('post-activation window (gate active)', () => {
  it('craftSendTx appends the marker last and excludes it from value sums', async () => {
    // The fixture pins the override inactive at manager construction;
    // the flip comes after it, before the gated build.
    const { wm, recipient } = managerWithUtxos([{ value: '2000000' }])
    setChainAnchorGateOverride({ active: true, network: 'regtest' })
    const craftSendTx = helper<SendHelper>(wm, 'craftSendTx')
    const [tx] = await craftSendTx(recipient, 1_000_000)
    const marker = tx.outputs.at(-1)!
    expect(marker.satoshis).toBe(-2)
    expect(marker.script.toHex()).toBe(SPLIT_MARKER_SCRIPT_HEX)
    expect(markerOutputs(tx).length).toBe(1)
    // payout and change carry the value; the -2 marker is excluded
    expect(sumOutputs(tx)).toBe(
      tx.outputs
        .slice(0, -1)
        .map(o => BigInt(o.satoshis))
        .reduce((sum, value) => sum + value, 0n),
    )
    expect(tx.verify()).toBe(true)
    expect(tx.getChainAnchor()).not.toBeNull()
  })

  it('craftRankTx appends the marker last on a vote', async () => {
    const { wm } = managerWithUtxos([{ value: '200000000' }])
    setChainAnchorGateOverride({ active: true, network: 'regtest' })
    const craftRankTx = helper<RankHelper>(wm, 'craftRankTx')
    const [tx] = await craftRankTx(
      [{ sentiment: 'positive', platform: 'twitter', profileId: 'alice' }],
      String(RANK_OUTPUT_MIN_VALUE),
    )
    const marker = tx.outputs.at(-1)!
    expect(marker.satoshis).toBe(-2)
    expect(marker.script.toHex()).toBe(SPLIT_MARKER_SCRIPT_HEX)
    expect(tx.verify()).toBe(true)
  })

  it('consolidateUtxos closes every broadcast chunk with the marker', async () => {
    const { wm } = managerWithUtxos([{ value: '500' }, { value: '400' }])
    setChainAnchorGateOverride({ active: true, network: 'regtest' })
    const records = recordBroadcasts(wm)
    const consolidate = helper<Consolidate>(wm, 'consolidateUtxos')
    const { txids } = await consolidate()
    expect(txids.length).toBe(1)
    expect(records[0]!.outputValues.at(-1)).toBe(-2)
  })
})

// ─── Per-send resolution across the boundary (frozen clock) ────────────

describe('the boundary crossing resolves per send', () => {
  it('one MTP sample below the instant: no marker; at the instant: marker, anchor, fork id', async () => {
    const { wm, recipient } = managerWithUtxos([{ value: '2000000' }])
    // The fixture pins the override inactive; clear it so the mainnet
    // MTP signal decides (mainnet's fork-id instant equals the split-
    // marker instant, so all three gates flip together here).
    setChainAnchorGateOverride(null)
    const craftSendTx = helper<SendHelper>(wm, 'craftSendTx')

    setChainAnchorTipProvider(tipWithMtp(SPLIT_MARKER_ACTIVATION_TIME - 1))
    const [pre] = await craftSendTx(recipient, 1_000_000)
    expect(markerOutputs(pre)).toEqual([])
    expect(pre.getChainAnchor()).toBeNull()
    expect(pre.forkId).toBe('auto')
    expect(pre.verify()).toBe(true)

    // The tip's median reaches the instant: the NEXT send from the same
    // manager re-resolves every gate per send and carries the marker.
    setChainAnchorTipProvider(tipWithMtp(SPLIT_MARKER_ACTIVATION_TIME))
    resetChainAnchorMtpCache()
    const [post] = await craftSendTx(recipient, 1_000_000)
    const marker = post.outputs.at(-1)!
    expect(marker.satoshis).toBe(-2)
    expect(marker.script.toHex()).toBe(SPLIT_MARKER_SCRIPT_HEX)
    expect(post.getChainAnchor()?.toString('hex')).toBe(
      MAINNET_CHAIN_ANCHOR_INTERNAL.toString('hex'),
    )
    expect(post.verify()).toBe(true)
  })
})

// ─── The marker-hidden-from-history decode path stays intact ───────────

describe('decode-path compatibility', () => {
  it('a post-activation send decodes with the marker excluded by the history path', async () => {
    const { wm, recipient } = managerWithUtxos([{ value: '2000000' }])
    setChainAnchorGateOverride({ active: true, network: 'regtest' })
    const craftSendTx = helper<SendHelper>(wm, 'craftSendTx')
    const [signed] = await craftSendTx(recipient, 1_000_000)
    const decoded = new Transaction(signed.toBuffer())
    const shape = {
      txid: 'decode-check',
      outputs: decoded.outputs.map(output => ({
        outputScript: output.script.toHex(),
        value: String(output.satoshis),
      })),
    }
    expect(shape.outputs.length).toBe(3)
    // The funnel's marker bytes are exactly what the decode path excludes
    expect(
      isSplitMarkerOutput(shape.outputs[2]!.outputScript, shape.outputs[2]!.value),
    ).toBe(true)
    // The scan finds the wallet's change output (index 1), never the
    // marker (index 2)
    expect(firstWalletReceiveIndex(shape, ownScriptHex(wm))).toBe(1)
  })

  it('a pre-activation send decodes marker-less and credits the change output', async () => {
    const { wm, recipient } = managerWithUtxos([{ value: '2000000' }])
    const craftSendTx = helper<SendHelper>(wm, 'craftSendTx')
    const [signed] = await craftSendTx(recipient, 1_000_000)
    const decoded = new Transaction(signed.toBuffer())
    const shape = {
      txid: 'decode-check-pre',
      outputs: decoded.outputs.map(output => ({
        outputScript: output.script.toHex(),
        value: String(output.satoshis),
      })),
    }
    expect(shape.outputs.length).toBe(2)
    expect(
      shape.outputs.some(o => o.outputScript === SPLIT_MARKER_SCRIPT_HEX),
    ).toBe(false)
    expect(firstWalletReceiveIndex(shape, ownScriptHex(wm))).toBe(1)
  })
})
