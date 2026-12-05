/**
 * Split-marker exclusion through the extension's ws mempool-added path
 * (DEV-507)
 *
 * ADR 004 marker transactions end with a trailing output carrying -2
 * satoshis on the split marker P2PKH script. These tests drive the pure
 * scan the background wallet module's mempool-added handler uses
 * (extracted verbatim from the handler loop) with chronik-shaped payloads
 * and assert the marker is never a payment or UTXO, while real wallet
 * outputs are still credited exactly once.
 *
 * Reference: xpi-ts lib/bitcore/transaction/output.ts (SPLIT_MARKER_*)
 * Reference: utils/marker.ts, entrypoints/background/modules/wallet.ts
 */

import { describe, it, expect } from 'vitest'
import { SPLIT_MARKER_SCRIPT_HEX } from 'xpi-ts/lib/bitcore'
import {
  firstWalletReceiveIndex,
  isSplitMarkerScriptHex,
} from '@/utils/marker'

// ─── Fixtures ───────────────────────────────────────────────────────────

const OWN_SCRIPT_HEX = '76a914111111111111111111111111111111111111111188ac'
const RECIPIENT_SCRIPT_HEX = '76a914222222222222222222222222222222222222222288ac'

function txOf(outputs: Array<{ outputScript: string; value: string }>) {
  return {
    txid: 'a'.repeat(64),
    outputs,
  }
}

/**
 * Mimic the handler's credit step on top of a fake wallet state, exactly
 * the way entrypoints/background/modules/wallet.ts does with the scan
 * result (first match wins, balance += value, UTXO cached at height -1).
 */
function creditLikeHandler(
  tx: { txid: string; outputs: Array<{ outputScript: string; value: string }> },
  receiveIdx: number | null,
  state: {
    balanceTotal: string
    utxos: Map<string, { value: string; height: number; isCoinbase: boolean }>
    isCoinbase: boolean
  },
): void {
  if (receiveIdx === null) return
  const outpoint = `${tx.txid}_${receiveIdx}`
  const output = tx.outputs[receiveIdx]!
  state.balanceTotal = (
    BigInt(state.balanceTotal) + BigInt(output.value)
  ).toString()
  state.utxos.set(outpoint, {
    value: output.value,
    height: -1,
    isCoinbase: state.isCoinbase,
  })
}

// ─── Predicate ──────────────────────────────────────────────────────────

describe('isSplitMarkerScriptHex', () => {
  it('matches the split marker script hex', () => {
    expect(isSplitMarkerScriptHex(SPLIT_MARKER_SCRIPT_HEX)).toBe(true)
  })

  it('rejects normal scripts, empty strings, and undefined', () => {
    expect(isSplitMarkerScriptHex(OWN_SCRIPT_HEX)).toBe(false)
    expect(isSplitMarkerScriptHex('')).toBe(false)
    expect(isSplitMarkerScriptHex(undefined)).toBe(false)
    expect(isSplitMarkerScriptHex(null)).toBe(false)
  })
})

// ─── Mempool-added scan path ────────────────────────────────────────────

describe('firstWalletReceiveIndex (mempool-added handler scan)', () => {
  it('a payment with a trailing marker: marker is not a payment, real output is credited', () => {
    const tx = txOf([
      { outputScript: RECIPIENT_SCRIPT_HEX, value: '1000' },
      { outputScript: OWN_SCRIPT_HEX, value: '5000' },
      // ADR 004 split marker: -2 satoshis, always last
      { outputScript: SPLIT_MARKER_SCRIPT_HEX, value: '-2' },
    ])
    const state = {
      balanceTotal: '0',
      utxos: new Map<
        string,
        { value: string; height: number; isCoinbase: boolean }
      >(),
      isCoinbase: false,
    }

    const idx = firstWalletReceiveIndex(tx, OWN_SCRIPT_HEX)
    expect(idx).toBe(1)
    creditLikeHandler(tx, idx, state)

    // Balance credited exactly the payment value — no -2 contamination
    expect(state.balanceTotal).toBe('5000')
    // UTXO cached at the real output index; no UTXO at the marker index
    expect(state.utxos.get(`${tx.txid}_1`)).toEqual({
      value: '5000',
      height: -1,
      isCoinbase: false,
    })
    expect(state.utxos.has(`${tx.txid}_2`)).toBe(false)
    expect(state.utxos.size).toBe(1)
  })

  it('a marker-only tx is not a deposit: scan returns null, nothing credited', () => {
    const tx = txOf([{ outputScript: SPLIT_MARKER_SCRIPT_HEX, value: '-2' }])
    const state = {
      balanceTotal: '7000',
      utxos: new Map<
        string,
        { value: string; height: number; isCoinbase: boolean }
      >(),
      isCoinbase: false,
    }
    const idx = firstWalletReceiveIndex(tx, OWN_SCRIPT_HEX)
    expect(idx).toBeNull()
    creditLikeHandler(tx, idx, state)
    expect(state.balanceTotal).toBe('7000')
    expect(state.utxos.size).toBe(0)
  })

  it('an already-cached outpoint is skipped; the next wallet output wins', () => {
    const tx = txOf([
      { outputScript: OWN_SCRIPT_HEX, value: '1000' },
      { outputScript: OWN_SCRIPT_HEX, value: '2000' },
    ])
    // Outpoint 0 is already in the UTXO cache
    const cached = new Set([`${tx.txid}_0`])
    const idx = firstWalletReceiveIndex(tx, OWN_SCRIPT_HEX, i =>
      cached.has(`${tx.txid}_${i}`),
    )
    expect(idx).toBe(1)
  })

  it('only the FIRST wallet output is credited (handler is first-match-wins)', () => {
    const tx = txOf([
      { outputScript: OWN_SCRIPT_HEX, value: '3000' },
      { outputScript: OWN_SCRIPT_HEX, value: '4000' },
      { outputScript: SPLIT_MARKER_SCRIPT_HEX, value: '-2' },
    ])
    const idx = firstWalletReceiveIndex(tx, OWN_SCRIPT_HEX)
    expect(idx).toBe(0)
  })

  it('no wallet output at all → null (send to someone else)', () => {
    const tx = txOf([
      { outputScript: RECIPIENT_SCRIPT_HEX, value: '9000' },
      { outputScript: SPLIT_MARKER_SCRIPT_HEX, value: '-2' },
    ])
    expect(firstWalletReceiveIndex(tx, OWN_SCRIPT_HEX)).toBeNull()
  })
})
