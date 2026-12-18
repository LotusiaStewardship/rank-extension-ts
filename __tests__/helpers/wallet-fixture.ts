/**
 * Shared characterization fixtures (DEV-556).
 *
 * A fresh WalletManager per scenario. The manager's private helpers are
 * class-field arrow functions bound at construction, so a helper grabbed
 * from one instance always runs against that instance's state; tests must
 * not try to rebind a helper onto a different manager with `.call`.
 */
import {
  Address,
  HDPrivateKey,
  PrivateKey,
  Script,
  type Transaction,
} from 'xpi-ts/lib/bitcore'
import {
  WalletBuilder,
  WalletManager,
} from '@/entrypoints/background/modules/wallet'
import type { UtxoCache } from '@/entrypoints/background/modules/wallet'
import { setChainAnchorGateOverride } from '@/utils/chain-anchor'

/** BIP39 test vector #1 (public, funds the empty all-zero entropy wallet). */
export const CHARACTERIZATION_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'

/** A second public BIP39 vector used as the send recipient. */
export const RECIPIENT_MNEMONIC =
  'legal winner thank year wave sausage worth useful legal winner thank yellow'

export interface UtxoSpec {
  value: string
  isCoinbase?: boolean
  height?: number
}

/** Synthetic txid for UTXO `index`: index digits padded with "a" to 64 chars. */
export function fixtureTxid(index: number): string {
  return String(index).padStart(64, 'a')
}

/**
 * Build a WalletManager whose wallet is the characterization mnemonic and
 * whose UTXO cache holds the given specs. UTXO txids are synthetic
 * (index-padded to 64 hex chars) so assertions can name them. The chain
 * anchor gate is overridden inactive, which is what the live extension
 * resolves to while the activation instant is in the future; tests that
 * need a different gate state set it explicitly.
 */
export function managerWithUtxos(specs: UtxoSpec[]): {
  wm: WalletManager
  recipient: string
} {
  setChainAnchorGateOverride({ active: false, network: 'regtest' })
  const state = WalletBuilder.buildWalletState(CHARACTERIZATION_MNEMONIC)
  const wm = new WalletManager()
  const utxos: UtxoCache = new Map()
  let total = 0n
  specs.forEach((spec, index) => {
    const txid = fixtureTxid(index)
    utxos.set(`${txid}_0`, {
      value: spec.value,
      height: spec.height ?? 100,
      isCoinbase: spec.isCoinbase ?? false,
    })
    total += BigInt(spec.value)
  })
  ;(wm as unknown as { wallet: unknown }).wallet = {
    seedPhrase: state.seedPhrase,
    xPrivkey: HDPrivateKey.fromString(state.xPrivkey),
    signingKey: PrivateKey.fromWIF(state.signingKey),
    address: Address.fromString(state.address),
    script: Script.fromString(state.scriptHex),
    utxos,
    balance: { total: total.toString(), spendable: total.toString() },
    tipHeight: 150,
    tipHash: '',
    tipTimestamp: 0,
    medianTimestamp: 0,
  }
  return {
    wm,
    recipient: WalletBuilder.buildWalletState(RECIPIENT_MNEMONIC).address,
  }
}

/** Typed bracket access to a private arrow-field helper on a manager. */
export function helper<T>(wm: WalletManager, name: string): T {
  return (wm as unknown as Record<string, T>)[name]!
}

/** Sum of a transaction's output values, marker (-2) excluded. */
export function sumOutputs(tx: Transaction): bigint {
  return tx.outputs
    .filter(output => output.satoshis !== -2)
    .map(output => BigInt(output.satoshis))
    .reduce((sum, value) => sum + value, 0n)
}
