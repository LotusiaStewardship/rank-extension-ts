/**
 * Characterization: BIP44 derivation (DEV-556)
 *
 * Pins the wallet's derivation as the unmodified v1 code behaves, before
 * the W2 rebuild touches it. The derivation path is hardcoded to
 * m/44'/10605'/0'/0/0 (purpose 44, coin type 10605, account 0, change 0,
 * address index 0); the vectors were captured from the code under test,
 * not from an external reference, because no published golden vectors
 * exist for coin type 10605.
 *
 * A changed vector after this suite lands means the derivation changed.
 * That is a deliberate, reviewed protocol event, never a cleanup.
 *
 * Reference: entrypoints/background/modules/wallet.ts (WalletBuilder)
 * Reference: utils/constants.ts (WALLET_BIP44_PURPOSE/COINTYPE)
 */

import { describe, it, expect } from 'vitest'
import { HDPrivateKey } from 'xpi-ts/lib/bitcore'
import { WalletBuilder } from '@/entrypoints/background/modules/wallet'
import {
  CHARACTERIZATION_MNEMONIC,
  RECIPIENT_MNEMONIC,
} from './helpers/wallet-fixture'
import {
  WALLET_BIP44_COINTYPE,
  WALLET_BIP44_PURPOSE,
} from '@/utils/constants'

describe('BIP44 constants', () => {
  it('derives purpose 44, coin type 10605', () => {
    expect(WALLET_BIP44_PURPOSE).toBe(44)
    expect(WALLET_BIP44_COINTYPE).toBe(10605)
  })
})

describe('buildWalletState golden vectors (m/44\'/10605\'/0\'/0/0)', () => {
  const state = WalletBuilder.buildWalletState(CHARACTERIZATION_MNEMONIC)

  it('master xprv for the standard BIP39 vector', () => {
    expect(state.xPrivkey).toBe(
      'xprv9s21ZrQH143K3GJpoapnV8SFfukcVBSfeCficPSGfubmSFDxo1kuHnLisriDvSnRRuL2Qrg5ggqHKNVpxR86QEC8w35uxmGoggxtQTPvfUu',
    )
  })

  it('signing key WIF at the hardcoded path', () => {
    expect(state.signingKey).toBe(
      'L4AjaCubprFvgJWAUd6Qe9GsYvxF6X3HyARVHpUfJHwZqG2uKbbv',
    )
  })

  it('address in XAddress format', () => {
    expect(state.address).toBe('lotus_16PSJQrF8xbn6NmvRVM9sD12HvsyuQjLQNkQN6UG1')
  })

  it('p2pkh script payload (20-byte hash160) and script hex', () => {
    expect(state.scriptPayload).toBe(
      'fcb0371bd34ca11b0524312605d06c9ffaa60e7c',
    )
    expect(state.scriptHex).toBe(
      '76a914fcb0371bd34ca11b0524312605d06c9ffaa60e7c88ac',
    )
  })

  it('normalizes the mnemonic on the way through', () => {
    expect(state.seedPhrase).toBe(CHARACTERIZATION_MNEMONIC)
  })

  it('starts from an empty UTXO cache and zero balance', () => {
    expect(state.utxos).toBe('[]')
    expect(state.balance).toEqual({ total: '0', spendable: '0' })
    expect(state.tipHeight).toBe(0)
    expect(state.tipHash).toBe('')
  })

  it('is deterministic: the second build is identical', () => {
    const again = WalletBuilder.buildWalletState(CHARACTERIZATION_MNEMONIC)
    expect(again.signingKey).toBe(state.signingKey)
    expect(again.address).toBe(state.address)
  })

  it('a different mnemonic derives a different address', () => {
    const other = WalletBuilder.buildWalletState(RECIPIENT_MNEMONIC)
    expect(other.address).toBe('lotus_16PSJNthZzi6Mw7hKGvwadTCi4rYkURupLHEhouWx')
    expect(other.scriptPayload).toBe(
      'bcc1a32d2e02eb88d2cc3bc597fa97e54df7e2cb',
    )
  })
})

describe('path shape (current sharp edges, pinned)', () => {
  const hd = WalletBuilder.hdPrivkeyFromMnemonic(
    WalletBuilder.mnemonicFromSeedPhrase(CHARACTERIZATION_MNEMONIC),
  )

  it('derives exactly five levels: purpose, coin, account hardened; change and index not', () => {
    // Re-derive the same path by hand through the same SDK to show the
    // hardened/non-hardened mix; the result must equal WalletBuilder's.
    const manual = hd
      .deriveChild(44, true)
      .deriveChild(10605, true)
      .deriveChild(0, true)
      .deriveChild(0)
      .deriveChild(0)
    expect(manual.privateKey.toWIF()).toBe(
      'L4AjaCubprFvgJWAUd6Qe9GsYvxF6X3HyARVHpUfJHwZqG2uKbbv',
    )
  })

  it('deriveSigningKey takes no index: every call is address index 0', () => {
    // The method signature accepts a `path` argument that is never used;
    // passing a different path returns the same key. A future multi-address
    // wallet must add an index parameter, not pass a path string.
    const withBogusPath = WalletBuilder.deriveSigningKey(hd, "m/44'/1'/1'/1/1")
    expect(withBogusPath.toWIF()).toBe(
      'L4AjaCubprFvgJWAUd6Qe9GsYvxF6X3HyARVHpUfJHwZqG2uKbbv',
    )
  })
})

describe('mnemonic helpers', () => {
  it('accepts the standard 12-word vector and rejects a broken phrase', () => {
    expect(WalletBuilder.isValidSeedPhrase(CHARACTERIZATION_MNEMONIC)).toBe(true)
    expect(WalletBuilder.isValidSeedPhrase('not a phrase')).toBe(false)
  })

  it('generates a fresh 12-word mnemonic', () => {
    const words = WalletBuilder.newMnemonic().toString().split(' ')
    expect(words.length).toBe(12)
    expect(WalletBuilder.isValidSeedPhrase(words.join(' '))).toBe(true)
  })

  it('round-trips a seed phrase through the Mnemonic object', () => {
    const mnemonic = WalletBuilder.mnemonicFromSeedPhrase(
      CHARACTERIZATION_MNEMONIC,
    )
    expect(mnemonic.toString()).toBe(CHARACTERIZATION_MNEMONIC)
    expect(
      WalletBuilder.hdPrivkeyFromMnemonic(mnemonic).toString(),
    ).toBe(
      'xprv9s21ZrQH143K3GJpoapnV8SFfukcVBSfeCficPSGfubmSFDxo1kuHnLisriDvSnRRuL2Qrg5ggqHKNVpxR86QEC8w35uxmGoggxtQTPvfUu',
    )
  })
})
