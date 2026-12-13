/**
 * Characterization: send fee and change semantics (DEV-556, gate DEV-630)
 *
 * Pins how the wallet builds a plain Lotus send at 2 sat/byte: a payout
 * output to the recipient, a change output to the wallet, and the ADR 004
 * split marker last — but only while the chain-anchor and split-marker
 * rule is active (DEV-630): the pre-activation node rejects the marker's
 * -2 output (bad-txns-vout-negative), so an inactive gate sends payout
 * plus change with no marker at all. The change value is identical on
 * both sides (the SDK computes it from the pre-marker estimate); only
 * the -2 output rides the activation. The fee is estimated from the
 * pre-marker size (estimatedSize * 2) and absorbed by the change output;
 * the marker's -2 value is excluded from the SDK's value sums. Inputs
 * are picked first-fit in UTXO-cache insertion order, stopping once
 * inputAmount covers the requested value; a tx too large has inputs
 * popped until it fits WALLET_MAX_TX_SIZE.
 *
 * Pinned sharp edges:
 * - a sub-dust change output is silently dropped by the SDK, so the
 *   effective fee becomes the whole remainder.
 * - needsUtxoConsolidation can never be true today: buildSendTxShape pops
 *   inputs until the estimate is below WALLET_MAX_TX_SIZE, and the getter
 *   only fires on >=.
 *
 * Reference: entrypoints/background/modules/wallet.ts (buildSendTxShape,
 * craftSendTx, needsUtxoConsolidation), utils/chain-anchor.ts
 * (chainAnchorRuleActive), utils/constants.ts
 */

import { describe, it, expect, afterEach } from 'vitest'
import { SPLIT_MARKER_SCRIPT_HEX } from 'xpi-ts/lib/bitcore'
import {
  fixtureTxid,
  helper,
  managerWithUtxos,
  sumOutputs,
} from './helpers/wallet-fixture'
import { setChainAnchorGateOverride } from '@/utils/chain-anchor'
import { WALLET_MAX_TX_SIZE } from '@/utils/constants'

type SendTx = import('xpi-ts/lib/bitcore').Transaction
type SendHelper = (
  outAddress: string,
  outValue: number,
) => Promise<[SendTx, Array<{ txid: string; outIdx: number }>]>
type ShapeHelper = (
  outAddress: string,
  outValue: number,
  includeSplitMarker?: boolean,
) => [SendTx, Array<{ txid: string; outIdx: number }>]

afterEach(() => {
  setChainAnchorGateOverride(null)
})

describe('buildSendTxShape (unsigned shape)', () => {
  it('payout, change to self, and the marker last, before any signing', () => {
    const { wm, recipient } = managerWithUtxos([{ value: '2000000' }])
    const build = helper<ShapeHelper>(wm, 'buildSendTxShape')
    const [tx, spent] = build(recipient, 1_000_000)
    expect(tx.outputs.map(o => o.satoshis)).toEqual([1_000_000, 999_492, -2])
    // The payout script is the recipient's p2pkh; change pays back to the
    // wallet's own script.
    const ownScript = tx.outputs[1]!.script.toHex()
    expect(tx.outputs[0]!.script.toHex()).not.toBe(ownScript)
    expect(ownScript.startsWith('76a914')).toBe(true)
    expect(tx.outputs[2]!.script.toHex()).toBe(SPLIT_MARKER_SCRIPT_HEX)
    expect(tx.inputs.length).toBe(1)
    expect(spent).toEqual([{ txid: fixtureTxid(0), outIdx: 0 }])
  })

  it('includeSplitMarker=false drops the marker: the pre-activation shape', () => {
    // The gate flag down (what craftSendTx passes while the split-marker
    // rule is inactive): payout and change only, no -2 output anywhere,
    // and the change value is unchanged from the marker shape (the SDK
    // computes it from the pre-marker estimate either way).
    const { wm, recipient } = managerWithUtxos([{ value: '2000000' }])
    const build = helper<ShapeHelper>(wm, 'buildSendTxShape')
    const [tx] = build(recipient, 1_000_000, false)
    expect(tx.outputs.map(o => o.satoshis)).toEqual([1_000_000, 999_492])
    expect(tx.estimatedSize).toBe(226)
    expect(
      tx.outputs.some(o => o.script.toHex() === SPLIT_MARKER_SCRIPT_HEX),
    ).toBe(false)
  })

  it('the fee is absorbed by the change output (2 sat/byte estimate)', () => {
    const { wm, recipient } = managerWithUtxos([{ value: '2000000' }])
    const build = helper<ShapeHelper>(wm, 'buildSendTxShape')
    const [tx] = build(recipient, 1_000_000)
    // inputs: 2M, payout: 1M, marker: -2 (excluded), so change carries the
    // fee: 2M - 1M - 999492 = 508 sats of fee at the SDK's internal
    // estimate. The estimatedSize getter reads 260 after the marker
    // output is appended; pin both observed values.
    expect(sumOutputs(tx)).toBe(1_999_492n)
    expect(tx.estimatedSize).toBe(260)
  })
})

describe('input selection (first-fit over cache insertion order)', () => {
  it('spends just enough UTXOs to cover the requested value', async () => {
    const { wm, recipient } = managerWithUtxos([
      { value: '600000' },
      { value: '600000' },
    ])
    const craftSendTx = helper<SendHelper>(wm, 'craftSendTx')
    const [tx, spent] = await craftSendTx(recipient, 1_000_000)
    expect(spent.length).toBe(2)
    // 1.2M in, payout 1M, change carries the fee. The fixture pins the
    // gate inactive (pre-activation), so no marker rides the send.
    expect(tx.outputs.map(o => o.satoshis)).toEqual([1_000_000, 199_196])
    expect(tx.verify()).toBe(true)
  })

  it('stops after the first UTXO when it already covers the value', async () => {
    const { wm, recipient } = managerWithUtxos([
      { value: '2000000' },
      { value: '600000' },
    ])
    const craftSendTx = helper<SendHelper>(wm, 'craftSendTx')
    const [tx, spent] = await craftSendTx(recipient, 1_000_000)
    expect(spent.length).toBe(1)
    expect(tx.inputs.length).toBe(1)
  })

  it('an immature coinbase UTXO is skipped; a mature one is spendable', async () => {
    const { wm, recipient } = managerWithUtxos([
      { value: '2000000', isCoinbase: true, height: 140 },
      { value: '2000000', isCoinbase: true, height: 40 },
    ])
    const craftSendTx = helper<SendHelper>(wm, 'craftSendTx')
    const [tx, spent] = await craftSendTx(recipient, 1_000_000)
    // Tip 150: height 140 is 10 confirmations (immature), height 40 is 110.
    expect(spent.length).toBe(1)
    expect(tx.inputs.length).toBe(1)
  })
})

describe('fee absorption and the dust edge', () => {
  it('change below dust is dropped and the remainder becomes fee', async () => {
    const { wm, recipient } = managerWithUtxos([{ value: '1000' }])
    const craftSendTx = helper<SendHelper>(wm, 'craftSendTx')
    const [tx] = await craftSendTx(recipient, 50)
    // 1000 sats in, payout 50: the ~520-sat estimated fee would leave a
    // 430-sat change output, below the 546-sat dust limit, so the SDK
    // drops change entirely and the serialized fee is the remainder. The
    // inactive gate adds no marker, so the payout is the only output.
    expect(tx.outputs.map(o => o.satoshis)).toEqual([50])
    expect(tx.verify()).toBe(true)
  })

  it('the dropped-change edge holds with the marker too (post-activation)', async () => {
    const { wm, recipient } = managerWithUtxos([{ value: '1000' }])
    setChainAnchorGateOverride({ active: true, network: 'regtest' })
    const craftSendTx = helper<SendHelper>(wm, 'craftSendTx')
    const [tx] = await craftSendTx(recipient, 50)
    expect(tx.outputs.map(o => o.satoshis)).toEqual([50, -2])
    expect(tx.outputs.at(-1)!.script.toHex()).toBe(SPLIT_MARKER_SCRIPT_HEX)
    expect(tx.verify()).toBe(true)
  })
})

describe('the split-marker activation gate (DEV-630)', () => {
  it('pre-activation: no marker output, change last, verify passes', async () => {
    // The fixture's override pins the gate inactive, which is what the
    // live wallet resolves to while the split-marker activation instant
    // is in the future: the node would reject the -2 output with
    // bad-txns-vout-negative, so the send carries none.
    const { wm, recipient } = managerWithUtxos([{ value: '2000000' }])
    const craftSendTx = helper<SendHelper>(wm, 'craftSendTx')
    const [tx] = await craftSendTx(recipient, 1_000_000)
    expect(tx.outputs.map(o => o.satoshis)).toEqual([1_000_000, 999_492])
    expect(
      tx.outputs.some(o => o.script.toHex() === SPLIT_MARKER_SCRIPT_HEX),
    ).toBe(false)
    expect(tx.verify()).toBe(true)
  })

  it('post-activation: the marker is the last output and verify passes', async () => {
    const { wm, recipient } = managerWithUtxos([{ value: '2000000' }])
    setChainAnchorGateOverride({ active: true, network: 'regtest' })
    const craftSendTx = helper<SendHelper>(wm, 'craftSendTx')
    const [tx] = await craftSendTx(recipient, 1_000_000)
    expect(tx.outputs.map(o => o.satoshis)).toEqual([1_000_000, 999_492, -2])
    expect(tx.outputs.at(-1)!.script.toHex()).toBe(SPLIT_MARKER_SCRIPT_HEX)
    expect(tx.verify()).toBe(true)
  })
})

describe('max tx size (input pop loop)', () => {
  it('pops inputs until the estimate fits WALLET_MAX_TX_SIZE', () => {
    const { wm, recipient } = managerWithUtxos(
      Array.from({ length: 2000 }, () => ({ value: '700' })),
    )
    const build = helper<ShapeHelper>(wm, 'buildSendTxShape')
    const total = 2000 * 700
    const [tx, spent] = build(recipient, total)
    expect(tx.estimatedSize).toBeLessThanOrEqual(WALLET_MAX_TX_SIZE)
    expect(tx.estimatedSize).toBe(99_980)
    // 2000 inputs gathered, popped back to 675 to fit.
    expect(tx.inputs.length).toBe(675)
    expect(spent.length).toBe(675)
  })
})

describe('needsUtxoConsolidation', () => {
  it('is false for a single healthy UTXO', () => {
    const { wm } = managerWithUtxos([{ value: '2000000' }])
    expect(wm.needsUtxoConsolidation).toBe(false)
  })

  it('is false even with 2000 dust UTXOs (the pop loop caps the estimate first)', () => {
    // Pinned sharp edge: the consolidation trigger compares the popped
    // shape against WALLET_MAX_TX_SIZE, so a wallet drowning in UTXOs
    // never reports needing consolidation. DEV-559 decision (W4): the
    // trigger stays unwired on purpose; consolidation is user-invoked
    // from the popup's Settings page.
    const { wm } = managerWithUtxos(
      Array.from({ length: 2000 }, () => ({ value: '700' })),
    )
    expect(wm.needsUtxoConsolidation).toBe(false)
  })

  it('is false for an empty wallet', () => {
    const { wm } = managerWithUtxos([])
    expect(wm.needsUtxoConsolidation).toBe(false)
  })
})
