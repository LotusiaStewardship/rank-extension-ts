/**
 * Characterization: RANK OP_RETURN outputs and the paid vote transaction
 * (DEV-556)
 *
 * Pins the v1 output shape the dashboard indexer and the explorer parse:
 * OP_RETURN, push4 "RANK", the sentiment opcode (positive OP_1, negative
 * OP_0, neutral OP_16), a one-byte platform id (twitter 0x01, lotusia
 * 0x00), a fixed-width profileId push (16 bytes for twitter, left zero
 * padded), and an optional postId push (twitter: the id as variable-length
 * big-endian hex). Paid votes carry RANK_OUTPUT_MIN_VALUE satoshis on the
 * first rank output; neutral ranks ride at zero.
 *
 * Two pinned sharp edges are deliberate pins, not endorsements:
 * - profileId is lowercased before encoding, so mixed-case input silently
 *   becomes lowercase on-chain.
 * - the crafted twitter postId is variable length, so the SDK's own
 *   fromScriptRANK decoder (readBigUInt64BE) throws RangeError on it. Only
 *   postId-less scripts round-trip through the SDK decoder today.
 *
 * Reference: entrypoints/background/modules/wallet.ts (craftRankOutput,
 * craftRankTx), utils/constants.ts (RANK_OUTPUT_MIN_VALUE)
 * Reference: xpi-ts lib/lokad (PlatformConfiguration, sentiment opcodes)
 */

import { describe, it, expect, afterEach } from 'vitest'
import { SPLIT_MARKER_SCRIPT_HEX } from 'xpi-ts/lib/bitcore'
import { fromScriptRANK } from 'xpi-ts/lib/lokad'
import { helper, managerWithUtxos } from './helpers/wallet-fixture'
import { WalletManager } from '@/entrypoints/background/modules/wallet'
import type { Output } from 'xpi-ts/lib/bitcore'
import { setChainAnchorGateOverride } from '@/utils/chain-anchor'
import { RANK_OUTPUT_MIN_VALUE } from '@/utils/constants'

type CraftRankOutput = (args: {
  satoshis: number
  sentiment: string
  platform: string
  profileId: string
  postId?: string
}) => Output

afterEach(() => {
  setChainAnchorGateOverride(null)
})

describe('minimum paid value', () => {
  it('the paid RANK output is worth 100 XPI (100000000 sats)', () => {
    expect(RANK_OUTPUT_MIN_VALUE).toBe(100_000_000)
  })
})

describe('craftRankOutput script shape', () => {
  const wm = new WalletManager()
  const craft = helper<CraftRankOutput>(wm, 'craftRankOutput')

  it('a paid positive twitter vote on alice encodes the pinned byte shape', () => {
    const output = craft({
      satoshis: RANK_OUTPUT_MIN_VALUE,
      sentiment: 'positive',
      platform: 'twitter',
      profileId: 'alice',
    })
    expect(output.satoshis).toBe(100_000_000)
    expect(output.script.toHex()).toBe(
      '6a0452414e4b510101100000000000000000000000616c696365',
    )
  })

  it('decodes back through the SDK decoder (no postId)', () => {
    const output = craft({
      satoshis: RANK_OUTPUT_MIN_VALUE,
      sentiment: 'positive',
      platform: 'twitter',
      profileId: 'alice',
    })
    expect(fromScriptRANK(output.script.toBuffer())).toEqual({
      sentiment: 'positive',
      platform: 'twitter',
      profileId: 'alice',
    })
  })

  it('profileId is lowercased before encoding (silent normalization)', () => {
    const upper = craft({
      satoshis: RANK_OUTPUT_MIN_VALUE,
      sentiment: 'positive',
      platform: 'twitter',
      profileId: 'ALICE',
    })
    const lower = craft({
      satoshis: RANK_OUTPUT_MIN_VALUE,
      sentiment: 'positive',
      platform: 'twitter',
      profileId: 'alice',
    })
    expect(upper.script.toHex()).toBe(lower.script.toHex())
  })

  it('negative sentiment is OP_0; a postId rides as variable-length big-endian hex', () => {
    const output = craft({
      satoshis: RANK_OUTPUT_MIN_VALUE,
      sentiment: 'negative',
      platform: 'twitter',
      profileId: 'bob',
      postId: '1835316210',
    })
    expect(output.script.toHex()).toBe(
      '6a0452414e4b0001011000000000000000000000000000626f62046d64b3f2',
    )
  })

  it('the SDK decoder cannot read the crafted variable-length postId (RangeError)', () => {
    // fromScriptRANK reads the twitter postId as a full uint64, but
    // toPostIdBuf emits BigInt(postId).toString(16) bytes. 1835316210 fits
    // four bytes, so the decoder reads out of bounds. Anything that needs
    // decode round-trips must either pad the postId or fix the SDK.
    const output = craft({
      satoshis: RANK_OUTPUT_MIN_VALUE,
      sentiment: 'negative',
      platform: 'twitter',
      profileId: 'bob',
      postId: '1835316210',
    })
    expect(() => fromScriptRANK(output.script.toBuffer())).toThrow(RangeError)
  })

  it('neutral sentiment is OP_16 and neutral outputs ride at zero value', () => {
    const output = craft({
      satoshis: 0,
      sentiment: 'neutral',
      platform: 'twitter',
      profileId: 'carol',
    })
    expect(output.satoshis).toBe(0)
    expect(output.script.toHex()).toBe(
      '6a0452414e4b6001011000000000000000000000006361726f6c',
    )
  })

  it('an unparsable profileId is rejected up front', () => {
    expect(() =>
      craft({
        satoshis: 0,
        sentiment: 'positive',
        platform: 'twitter',
        profileId: 'has space',
      }),
    ).toThrow('Invalid RANK output parameters')
  })

  it('an unknown sentiment is rejected up front', () => {
    expect(() =>
      craft({
        satoshis: 0,
        sentiment: 'angry',
        platform: 'twitter',
        profileId: 'alice',
      }),
    ).toThrow('Invalid RANK output parameters')
  })
})

describe('craftRankTx transaction shape', () => {
  it('pre-activation: paid vote, neutral rides, change last, no marker', async () => {
    const { wm } = managerWithUtxos([
      { value: '40000000' },
      { value: '40000000' },
      { value: '40000000' },
    ])
    const craftRankTx = helper<
      (
        ranks: Array<Record<string, unknown>>,
        voteAmountSats: string,
      ) => Promise<
        [
          import('xpi-ts/lib/bitcore').Transaction,
          Array<{ txid: string; outIdx: number }>,
        ]
      >
    >(wm, 'craftRankTx')
    const [tx, spent] = await craftRankTx(
      [
        { sentiment: 'positive', platform: 'twitter', profileId: 'alice' },
        { sentiment: 'neutral', platform: 'twitter', profileId: 'bob' },
      ],
      String(RANK_OUTPUT_MIN_VALUE),
    )
    // Output order: paid rank, neutral rank, change to self. The fixture
    // pins the gate inactive (DEV-630): the node rejects the marker's -2
    // output pre-activation (bad-txns-vout-negative), so no marker rides
    // the vote; the change value is what it is with the marker too (the
    // SDK computes it from the pre-marker estimate either way).
    expect(tx.outputs.map(o => o.satoshis)).toEqual([100000000, 0, 19998828])
    expect(tx.outputs[0]!.script.toHex().startsWith('6a0452414e4b')).toBe(true)
    expect(tx.outputs[1]!.script.toHex().startsWith('6a0452414e4b')).toBe(true)
    expect(
      tx.outputs.some(o => o.script.toHex() === SPLIT_MARKER_SCRIPT_HEX),
    ).toBe(false)
    expect(tx.verify()).toBe(true)
    // Inputs stop once inputAmount passes RANK_OUTPUT_MIN_VALUE: three
    // 40M UTXOs enter (120M > 100M), a fourth would be skipped.
    expect(tx.inputs.length).toBe(3)
    expect(spent.length).toBe(3)
  })

  it('post-activation: the split marker rides last (DEV-630)', async () => {
    const { wm } = managerWithUtxos([
      { value: '40000000' },
      { value: '40000000' },
      { value: '40000000' },
    ])
    setChainAnchorGateOverride({ active: true, network: 'regtest' })
    const craftRankTx = helper<
      (
        ranks: Array<Record<string, unknown>>,
        voteAmountSats: string,
      ) => Promise<
        [
          import('xpi-ts/lib/bitcore').Transaction,
          Array<{ txid: string; outIdx: number }>,
        ]
      >
    >(wm, 'craftRankTx')
    const [tx] = await craftRankTx(
      [
        { sentiment: 'positive', platform: 'twitter', profileId: 'alice' },
        { sentiment: 'neutral', platform: 'twitter', profileId: 'bob' },
      ],
      String(RANK_OUTPUT_MIN_VALUE),
    )
    // Output order: paid rank, neutral rank, change to self, marker last.
    expect(tx.outputs.map(o => o.satoshis)).toEqual([
      100000000, 0, 19998828, -2,
    ])
    expect(tx.outputs[3]!.script.toHex()).toBe(SPLIT_MARKER_SCRIPT_HEX)
    expect(tx.verify()).toBe(true)
  })

  it('input selection stops at the threshold even with more UTXOs available', async () => {
    const { wm } = managerWithUtxos([
      { value: '40000000' },
      { value: '40000000' },
      { value: '40000000' },
      { value: '40000000' },
    ])
    const craftRankTx = helper<
      (
        ranks: Array<Record<string, unknown>>,
        voteAmountSats: string,
      ) => Promise<
        [
          import('xpi-ts/lib/bitcore').Transaction,
          Array<{ txid: string; outIdx: number }>,
        ]
      >
    >(wm, 'craftRankTx')
    const [tx] = await craftRankTx(
      [{ sentiment: 'positive', platform: 'twitter', profileId: 'alice' }],
      String(RANK_OUTPUT_MIN_VALUE),
    )
    expect(tx.inputs.length).toBe(3)
  })

  it('gathers enough inputs for a vote above the 100 XPI threshold', async () => {
    // Two 120 XPI UTXOs and a 150 XPI vote: the first input crosses the old
    // fixed 100 XPI threshold but cannot fund the paid output plus fee, so
    // the loop must gather against the vote amount plus fee.
    const { wm } = managerWithUtxos([
      { value: '120000000' },
      { value: '120000000' },
    ])
    const craftRankTx = helper<
      (
        ranks: Array<Record<string, unknown>>,
        voteAmountSats: string,
      ) => Promise<
        [
          import('xpi-ts/lib/bitcore').Transaction,
          Array<{ txid: string; outIdx: number }>,
        ]
      >
    >(wm, 'craftRankTx')
    const [tx] = await craftRankTx(
      [{ sentiment: 'positive', platform: 'twitter', profileId: 'alice' }],
      '150000000',
    )
    expect(tx.inputs.length).toBe(2)
    expect(tx.outputs[0]!.satoshis).toBe(150000000)
    expect(tx.verify()).toBe(true)
  })

  it('gathers another input when the crossing lands within fee of the vote amount', async () => {
    // One UTXO of 100 XPI plus one satoshi crosses the old fixed threshold
    // with one satoshi left for the fee. The loop must keep gathering until
    // the inputs cover the vote amount plus the estimated fee.
    const { wm } = managerWithUtxos([
      { value: '100000001' },
      { value: '40000000' },
    ])
    const craftRankTx = helper<
      (
        ranks: Array<Record<string, unknown>>,
        voteAmountSats: string,
      ) => Promise<
        [
          import('xpi-ts/lib/bitcore').Transaction,
          Array<{ txid: string; outIdx: number }>,
        ]
      >
    >(wm, 'craftRankTx')
    const [tx] = await craftRankTx(
      [{ sentiment: 'positive', platform: 'twitter', profileId: 'alice' }],
      String(RANK_OUTPUT_MIN_VALUE),
    )
    expect(tx.inputs.length).toBe(2)
    expect(tx.outputs[0]!.satoshis).toBe(RANK_OUTPUT_MIN_VALUE)
    expect(tx.verify()).toBe(true)
  })

  it('gathers only until the inputs cover the vote plus fee', async () => {
    // A 1M vote is covered by the first 2M UTXO once the fee is included:
    // the second UTXO stays out of the tx.
    const { wm } = managerWithUtxos([
      { value: '2000000' },
      { value: '1000000' },
    ])
    const craftRankTx = helper<
      (
        ranks: Array<Record<string, unknown>>,
        voteAmountSats: string,
      ) => Promise<
        [
          import('xpi-ts/lib/bitcore').Transaction,
          Array<{ txid: string; outIdx: number }>,
        ]
      >
    >(wm, 'craftRankTx')
    const [tx] = await craftRankTx(
      [{ sentiment: 'positive', platform: 'twitter', profileId: 'alice' }],
      '1000000',
    )
    expect(tx.inputs.length).toBe(1)
    expect(tx.verify()).toBe(true)
  })

  it('gathers multiple inputs below the old threshold until the vote plus fee is covered', async () => {
    // Two 0.6 XPI UTXOs sit far below the old 100 XPI threshold; a 1 XPI
    // vote needs both of them to cover the paid value plus fee.
    const { wm } = managerWithUtxos([
      { value: '600000' },
      { value: '600000' },
    ])
    const craftRankTx = helper<
      (
        ranks: Array<Record<string, unknown>>,
        voteAmountSats: string,
      ) => Promise<
        [
          import('xpi-ts/lib/bitcore').Transaction,
          Array<{ txid: string; outIdx: number }>,
        ]
      >
    >(wm, 'craftRankTx')
    const [tx] = await craftRankTx(
      [{ sentiment: 'positive', platform: 'twitter', profileId: 'alice' }],
      '1000000',
    )
    expect(tx.inputs.length).toBe(2)
    expect(tx.verify()).toBe(true)
  })

  it('an immature coinbase UTXO is excluded from vote inputs', async () => {
    const { wm } = managerWithUtxos([
      { value: '40000000', isCoinbase: true, height: 140 },
      { value: '40000000', isCoinbase: true, height: 40 },
    ])
    const craftRankTx = helper<
      (
        ranks: Array<Record<string, unknown>>,
        voteAmountSats: string,
      ) => Promise<
        [
          import('xpi-ts/lib/bitcore').Transaction,
          Array<{ txid: string; outIdx: number }>,
        ]
      >
    >(wm, 'craftRankTx')
    // Tip height 150: the height-140 coinbase has 10 confirmations (< 100,
    // immature, excluded); the height-40 one has 110 (mature, included).
    const [tx] = await craftRankTx(
      [{ sentiment: 'positive', platform: 'twitter', profileId: 'alice' }],
      '1000',
    )
    expect(tx.inputs.length).toBe(1)
    expect(tx.verify()).toBe(true)
  })
})

describe('craftRankTx gate interaction', () => {
  it('builds and verifies with the chain-anchor gate inactive: no anchor, no fork pin, no marker', async () => {
    // setChainAnchorGateOverride({active:false}) is applied by the fixture;
    // today's wall clock is before the activation margin anyway, but the
    // override pins the state so this suite cannot start failing at the
    // activation boundary. DEV-630: an inactive gate also means no split
    // marker, so the change output closes the vote.
    const { wm } = managerWithUtxos([{ value: '200000000' }])
    const craftRankTx = helper<
      (
        ranks: Array<Record<string, unknown>>,
        voteAmountSats: string,
      ) => Promise<
        [
          import('xpi-ts/lib/bitcore').Transaction,
          Array<{ txid: string; outIdx: number }>,
        ]
      >
    >(wm, 'craftRankTx')
    const [tx] = await craftRankTx(
      [{ sentiment: 'positive', platform: 'twitter', profileId: 'alice' }],
      String(RANK_OUTPUT_MIN_VALUE),
    )
    expect(tx.verify()).toBe(true)
    expect(tx.outputs.at(-1)!.satoshis).not.toBe(-2)
    expect(
      tx.outputs.some(o => o.script.toHex() === SPLIT_MARKER_SCRIPT_HEX),
    ).toBe(false)
  })

  it('with the gate active the vote closes with the split marker', async () => {
    const { wm } = managerWithUtxos([{ value: '200000000' }])
    setChainAnchorGateOverride({ active: true, network: 'regtest' })
    const craftRankTx = helper<
      (
        ranks: Array<Record<string, unknown>>,
        voteAmountSats: string,
      ) => Promise<
        [
          import('xpi-ts/lib/bitcore').Transaction,
          Array<{ txid: string; outIdx: number }>,
        ]
      >
    >(wm, 'craftRankTx')
    const [tx] = await craftRankTx(
      [{ sentiment: 'positive', platform: 'twitter', profileId: 'alice' }],
      String(RANK_OUTPUT_MIN_VALUE),
    )
    expect(tx.verify()).toBe(true)
    expect(tx.outputs.at(-1)!.satoshis).toBe(-2)
    expect(tx.outputs.at(-1)!.script.toHex()).toBe(SPLIT_MARKER_SCRIPT_HEX)
  })
})

describe('rank tx manager typing', () => {
  it('exposes WalletManager from the background module', () => {
    expect(new WalletManager().queue).toEqual({ busy: false, pending: [] })
  })
})
