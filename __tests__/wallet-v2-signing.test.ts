/**
 * Structural signing verification for the rebuilt wallet (DEV-557)
 *
 * Proves the ADR 004 send path end to end without a network: the signing
 * funnel commits the network anchor exactly while the rules are active,
 * pins the fork id, signs SIGHASH_ALL only (NONE and SINGLE refused while
 * the rules are active), and produces a transaction whose serialized
 * bytes decode with the split marker as the last output (the marker rides
 * its own activation gate; the active-window shapes here are built with
 * the override active, the inactive ones without a marker). The anchor is
 * proven to be inside the signatures, not transaction data: stripping it
 * after signing invalidates the signatures.
 *
 * Reference: entrypoints/background/modules/wallet-signing.ts
 * Reference: xpi-ts lib/bitcore (chainAnchor, Signature, SPLIT_MARKER_*)
 */

import { describe, it, expect, afterEach } from 'vitest'
import {
  CHAIN_FORK_ID,
  CHAIN_ANCHOR_SIGHASH_REFUSAL,
  REGTEST_CHAIN_ANCHOR_HEX,
  SPLIT_MARKER_SCRIPT_HEX,
  Signature,
  Transaction,
} from 'xpi-ts/lib/bitcore'
import {
  WALLET_SIGHASH_TYPE,
  signWithAdr004Gates,
} from '@/entrypoints/background/modules/wallet-signing'
import {
  CHARACTERIZATION_MNEMONIC,
  helper,
  managerWithUtxos,
  type UtxoSpec,
} from './helpers/wallet-fixture'
import { WalletBuilder } from '@/entrypoints/background/modules/wallet'
import { setChainAnchorGateOverride } from '@/utils/chain-anchor'

type BuildShape = (
  outAddress: string,
  outValue: number,
  includeSplitMarker: boolean,
) => [
  Transaction,
  Array<{ txid: string; outIdx: number }>,
]

/** The characterization wallet's signing key in WIF. */
const SIGNING_KEY_WIF = WalletBuilder.buildWalletState(
  CHARACTERIZATION_MNEMONIC,
).signingKey

/** The SDK stores the anchor in internal byte order (reversed display hex). */
const REGTEST_CHAIN_ANCHOR_INTERNAL = Buffer.from(
  REGTEST_CHAIN_ANCHOR_HEX,
  'hex',
).reverse()

/**
 * An unsigned send shape to sign. `includeSplitMarker` follows the gate
 * the caller means: `false` is the pre-activation shape (payout, change),
 * `true` is the post-activation shape (marker last). The gate resolves
 * per build, never at manager construction.
 */
function unsignedSendShape(
  specs: UtxoSpec[],
  outValue: number,
  includeSplitMarker: boolean,
): Transaction {
  const { wm, recipient } = managerWithUtxos(specs)
  const build = helper<BuildShape>(wm, 'buildSendTxShape')
  const [tx] = build(recipient, outValue, includeSplitMarker)
  return tx
}

/**
 * An unsigned send shape built while the chain-anchor rules are ACTIVE.
 * The fixture pins the override inactive at manager construction, so the
 * override flips AFTER it and BEFORE the build: the split marker rides
 * the gate at build time (DEV-557), so a post-activation shape carries
 * the marker and the funnel below signs it under the same active gate.
 */
function unsignedSendShapeUnderActiveGate(
  specs: UtxoSpec[],
  outValue: number,
): Transaction {
  const { wm, recipient } = managerWithUtxos(specs)
  setChainAnchorGateOverride({ active: true, network: 'regtest' })
  const build = helper<BuildShape>(wm, 'buildSendTxShape')
  const [tx] = build(recipient, outValue, true)
  return tx
}

afterEach(() => {
  setChainAnchorGateOverride(null)
})

describe('WALLET_SIGHASH_TYPE', () => {
  it('is SIGHASH_ALL with the fork-id bit (0x41) and nothing else', () => {
    expect(WALLET_SIGHASH_TYPE).toBe(
      Signature.SIGHASH_ALL | Signature.SIGHASH_FORKID,
    )
    expect(WALLET_SIGHASH_TYPE).toBe(0x41)
  })
})

describe('signing with the rules inactive', () => {
  // managerWithUtxos pins the override { active: false, network: 'regtest' }
  it('signs unanchored, leaves the SDK fork policy in charge, and verifies', async () => {
    const tx = unsignedSendShape([{ value: '2000000' }], 1_000_000, false)
    const signed = await signWithAdr004Gates(tx, SIGNING_KEY_WIF)
    expect(signed.getChainAnchor()).toBeNull()
    expect(signed.forkId).toBe('auto')
    expect(signed.verify()).toBe(true)
  })

  it('an unanchored transaction still accepts SIGHASH_NONE (refusal window is the active window)', () => {
    // Rule 3 binds only while the rules are active: without a committed
    // anchor the SDK takes the caller's signature hash type.
    const tx = unsignedSendShape([{ value: '2000000' }], 1_000_000, false)
    expect(() =>
      tx.sign(SIGNING_KEY_WIF, Signature.SIGHASH_NONE),
    ).not.toThrow()
  })
})

describe('signing with the rules active', () => {
  it('commits the network anchor constant and pins the fork id', async () => {
    const signed = await signWithAdr004Gates(
      unsignedSendShapeUnderActiveGate([{ value: '2000000' }], 1_000_000),
      SIGNING_KEY_WIF,
    )
    expect(signed.getChainAnchor()?.toString('hex')).toBe(
      REGTEST_CHAIN_ANCHOR_INTERNAL.toString('hex'),
    )
    expect(signed.forkId).toBe(CHAIN_FORK_ID)
    expect(signed.verify()).toBe(true)
  })

  it('SIGHASH_NONE is refused while the anchor is committed', async () => {
    const signed = await signWithAdr004Gates(
      unsignedSendShapeUnderActiveGate([{ value: '2000000' }], 1_000_000),
      SIGNING_KEY_WIF,
    )
    // The signed tx has committed signatures; a fresh unsigned shape with
    // the same committed anchor is what a NONE/SINGLE caller would offer.
    const tx = unsignedSendShape([{ value: '2000000' }], 1_000_000, false)
    tx.chainAnchor(REGTEST_CHAIN_ANCHOR_HEX)
    expect(() => tx.sign(SIGNING_KEY_WIF, Signature.SIGHASH_NONE)).toThrow(
      CHAIN_ANCHOR_SIGHASH_REFUSAL,
    )
    expect(signed.verify()).toBe(true)
  })

  it('SIGHASH_SINGLE is refused while the anchor is committed', () => {
    const tx = unsignedSendShape([{ value: '2000000' }], 1_000_000, false)
    tx.chainAnchor(REGTEST_CHAIN_ANCHOR_HEX)
    expect(() => tx.sign(SIGNING_KEY_WIF, Signature.SIGHASH_SINGLE)).toThrow(
      CHAIN_ANCHOR_SIGHASH_REFUSAL,
    )
  })

  it('the anchor lives inside the signatures: stripping it invalidates them', async () => {
    const signed = await signWithAdr004Gates(
      unsignedSendShapeUnderActiveGate([{ value: '2000000' }], 1_000_000),
      SIGNING_KEY_WIF,
    )
    expect(signed.verify()).toBe(true)
    // The anchor is signing policy, not transaction data: taking it back
    // out changes every preimage the signatures committed to.
    signed.chainAnchor(null)
    expect(signed.verify()).not.toBe(true)
  })
})

describe('serialized transaction shape (no network)', () => {
  it('decodes from its own bytes with the split marker last', async () => {
    const signed = await signWithAdr004Gates(
      unsignedSendShapeUnderActiveGate(
        [{ value: '600000' }, { value: '600000' }],
        1_000_000,
      ),
      SIGNING_KEY_WIF,
    )
    const decoded = new Transaction(signed.toBuffer())
    // The anchor is signing policy: it is never serialized with the
    // transaction, so the decoded bytes carry none of it.
    expect(decoded.toBuffer().toString('hex')).toBe(
      signed.toBuffer().toString('hex'),
    )
    expect(decoded.getChainAnchor()).toBeNull()
    expect(decoded.outputs.length).toBe(3)
    const marker = decoded.outputs.at(-1)!
    expect(marker.satoshis).toBe(-2)
    expect(marker.script.toHex()).toBe(SPLIT_MARKER_SCRIPT_HEX)
    // Payout carries the requested value; marker excluded from value sums
    expect(decoded.outputs[0]!.satoshis).toBe(1_000_000)
    expect(signed.verify()).toBe(true)
  })
})

describe('explicit SIGHASH_ALL byte parity with the SDK default', () => {
  it('signing with WALLET_SIGHASH_TYPE serializes identically to the default', () => {
    const implicit = unsignedSendShape([{ value: '2000000' }], 1_000_000, false)
    implicit.sign(SIGNING_KEY_WIF)
    const explicit = unsignedSendShape([{ value: '2000000' }], 1_000_000, false)
    explicit.sign(SIGNING_KEY_WIF, WALLET_SIGHASH_TYPE)
    // Deterministic (RFC 6979) signatures: same tx shape and key, same
    // bytes, so routing every path through the explicit funnel changes
    // nothing about what v1 broadcast.
    expect(explicit.toBuffer().toString('hex')).toBe(
      implicit.toBuffer().toString('hex'),
    )
  })
})
