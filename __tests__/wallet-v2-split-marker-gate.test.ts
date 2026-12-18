/**
 * The split-marker gate boundary on the wallet funnel (DEV-557, gate DEV-630,
 * stored MTP DEV-669)
 *
 * The split marker rides the chain-anchor activation instant, resolved per
 * send from the wallet manager's stored chain state (utils/chain-anchor,
 * chainAnchorRuleActive): before the instant a node rejects the -2 marker
 * output (bad-txns-vout-negative), so the pre-activation shapes carry no
 * marker and every output is non-negative; from the instant on the marker
 * is present, last, excluded from value sums, and recognized by the
 * marker-hidden-from-history decode path.
 *
 * The boundary is crossed with a frozen clock: the gate's median-time-past
 * signal decides from the manager's stored block state, so the wall clock
 * never matters here and the suite cannot start failing at the real
 * activation boundary.
 *
 * Pre- and post-activation send, send-shape, and vote shapes are pinned by
 * characterization-send.test.ts and characterization-rank-opreturn.test.ts;
 * the consolidation chunk shapes are pinned by
 * characterization-consolidation.test.ts. This file keeps the per-send
 * boundary crossing, the consolidation gate on/off checks, and the
 * decode-path compatibility.
 *
 * Reference: entrypoints/background/modules/wallet.ts (craftSendTx,
 * buildSendTxShape, consolidateUtxos)
 * Reference: utils/chain-anchor.ts (chainAnchorRuleActive,
 * setChainAnchorTipStateSource), utils/marker.ts
 */

import { describe, it, expect, afterEach } from 'vitest'
import {
  CHAIN_FORK_ID,
  MAINNET_CHAIN_ANCHOR_HEX,
  SPLIT_MARKER_ACTIVATION_TIME,
  SPLIT_MARKER_SCRIPT_HEX,
  Transaction,
} from 'xpi-ts/lib/bitcore'
import { firstWalletReceiveIndex, isSplitMarkerOutput } from '@/utils/marker'
import {
  setChainAnchorGateOverride,
  setChainAnchorTipStateSource,
} from '@/utils/chain-anchor'
import { helper, managerWithUtxos } from './helpers/wallet-fixture'
import type { WalletManager } from '@/entrypoints/background/modules/wallet'

type SendTx = Transaction
type SendHelper = (
  outAddress: string,
  outValue: number,
) => Promise<[SendTx, Array<{ txid: string; outIdx: number }>]>
type Consolidate = () => Promise<{
  txids: string[]
  spentInputs: Array<{ txid: string; outIdx: number }>
}>

/** The wallet's own script hex (change outputs pay to it). */
function ownScriptHex(wm: WalletManager): string {
  return wm.scriptHex!
}

/** The tx's marker outputs: script AND -2 value, the decode path's test. */
function markerOutputs(tx: SendTx): Array<{ satoshis: number }> {
  return tx.outputs.filter(
    output =>
      output.script.toHex() === SPLIT_MARKER_SCRIPT_HEX &&
      output.satoshis === -2,
  )
}

/** A stored tip block state whose node-served MTP is exactly `mtp`. */
function storedTip(mtp: number, height = 1_500_000) {
  return {
    tipHash: `tip-${mtp}`,
    tipHeight: height,
    // The tip's own timestamp sits above its median by construction
    tipTimestamp: mtp + 5,
    medianTimestamp: mtp,
  }
}

/** Wire a fake chronik that parses each broadcast and records its shape. */
function recordBroadcasts(wm: WalletManager): Array<{
  inputs: number
  outputValues: number[]
}> {
  const records: Array<{ inputs: number; outputValues: number[] }> = []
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

/** The mainnet anchor as the SDK stores it (internal byte order). */
const MAINNET_CHAIN_ANCHOR_INTERNAL = Buffer.from(
  MAINNET_CHAIN_ANCHOR_HEX,
  'hex',
).reverse()

afterEach(() => {
  setChainAnchorGateOverride(null)
  setChainAnchorTipStateSource(null)
})

// ─── Per-send resolution across the boundary (frozen clock) ────────────

describe('the boundary crossing resolves per send', () => {
  it('one MTP sample below the instant: no marker; at the instant: marker, anchor, fork id', async () => {
    const { wm, recipient } = managerWithUtxos([{ value: '2000000' }])
    // The fixture pins the override inactive; clear it so the mainnet
    // MTP signal decides (mainnet's fork-id instant equals the split-
    // marker instant, so all three gates flip together here). The gate
    // reads this manager's stored chain state, as init wires it.
    setChainAnchorGateOverride(null)
    setChainAnchorTipStateSource(() => wm.chainState)
    wm.chainState = storedTip(SPLIT_MARKER_ACTIVATION_TIME - 1)
    const craftSendTx = helper<SendHelper>(wm, 'craftSendTx')

    const [pre] = await craftSendTx(recipient, 1_000_000)
    expect(markerOutputs(pre)).toEqual([])
    expect(pre.getChainAnchor()).toBeNull()
    expect(pre.forkId).toBe('auto')
    expect(pre.verify()).toBe(true)

    // The stored median reaches the instant (as a BlockConnected write
    // would); the NEXT send from the same manager re-resolves every gate
    // per send and carries the marker.
    wm.chainState = storedTip(SPLIT_MARKER_ACTIVATION_TIME, 1_500_001)
    const [post] = await craftSendTx(recipient, 1_000_000)
    const marker = post.outputs.at(-1)!
    expect(marker.satoshis).toBe(-2)
    expect(marker.script.toHex()).toBe(SPLIT_MARKER_SCRIPT_HEX)
    expect(post.getChainAnchor()?.toString('hex')).toBe(
      MAINNET_CHAIN_ANCHOR_INTERNAL.toString('hex'),
    )
    expect(post.forkId).toBe(CHAIN_FORK_ID)
    expect(post.verify()).toBe(true)
  })
})

// ─── Consolidation chunks follow the gate ──────────────────────────────

describe('consolidateUtxos respects the split-marker gate', () => {
  it('pre-activation: chunks are broadcast without a marker output', async () => {
    const { wm } = managerWithUtxos([{ value: '500' }, { value: '400' }])
    const records = recordBroadcasts(wm)
    const consolidate = helper<Consolidate>(wm, 'consolidateUtxos')
    const { txids } = await consolidate()
    expect(txids.length).toBe(1)
    expect(records[0]!.inputs).toBe(2)
    expect(records[0]!.outputValues.every(value => value >= 0)).toBe(true)
  })

  it('post-activation: every broadcast chunk closes with the marker', async () => {
    const { wm } = managerWithUtxos([{ value: '500' }, { value: '400' }])
    setChainAnchorGateOverride({ active: true, network: 'regtest' })
    const records = recordBroadcasts(wm)
    const consolidate = helper<Consolidate>(wm, 'consolidateUtxos')
    const { txids } = await consolidate()
    expect(txids.length).toBe(1)
    expect(records[0]!.outputValues.at(-1)).toBe(-2)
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
      isSplitMarkerOutput(
        shape.outputs[2]!.outputScript,
        shape.outputs[2]!.value,
      ),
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
