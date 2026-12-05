/**
 * ADR 004 per-network chain anchor constants and the gate override hook
 * (DEV-507)
 *
 * The anchor values are pinned from lotusd's chainparams asserts:
 * - mainnet anchors at block 1,428,771
 * - testnet anchors at its genesis block
 * - regtest anchors at its genesis block
 *
 * Gate override semantics (`setAdr004GateOverride`) are tested without
 * pinning any activation instant: the override short-circuits the wall
 * clock entirely, and regtest is unconditionally active without an
 * override, which makes set/restore assertions deterministic.
 *
 * Reference: lotusd/src/chainparams.cpp
 * Reference: utils/adr004.ts
 */

import { describe, it, expect, afterEach } from 'vitest'
import {
  CHAIN_FORK_ID,
  MAINNET_CHAIN_ANCHOR_HEX,
  REGTEST_CHAIN_ANCHOR_HEX,
  TESTNET_CHAIN_ANCHOR_HEX,
} from 'xpi-ts/lib/bitcore'
import {
  adr004AnchorActive,
  adr004ChainAnchor,
  adr004ForkId,
  setAdr004GateOverride,
  type Adr004Network,
} from '@/utils/adr004'

// Never leak an override between tests
afterEach(() => {
  setAdr004GateOverride(null)
})

// ─── Per-network anchor constants ───────────────────────────────────────

describe('per-network chain anchor constants', () => {
  it('mainnet anchor matches lotusd chainparams (block 1,428,771)', () => {
    expect(MAINNET_CHAIN_ANCHOR_HEX).toBe(
      '00000000004111e12901565a58cf742179df60679dba1c47696ba0cff0f6927c',
    )
  })

  it('testnet anchor matches the testnet genesis hash', () => {
    expect(TESTNET_CHAIN_ANCHOR_HEX).toBe(
      '00000000080a6c9633aae9d24b9acda10d7e6b028e7aa714069798d18ca7bad1',
    )
  })

  it('regtest anchor matches the regtest genesis hash', () => {
    expect(REGTEST_CHAIN_ANCHOR_HEX).toBe(
      '106050de32db2a668422cc34aa0f96d739d4189b8e5d6e763deeca527bba9c9f',
    )
  })

  it('adr004ChainAnchor resolves the right anchor per network under an active override', () => {
    const cases: Array<[Adr004Network, string]> = [
      ['mainnet', MAINNET_CHAIN_ANCHOR_HEX],
      ['testnet', TESTNET_CHAIN_ANCHOR_HEX],
      ['regtest', REGTEST_CHAIN_ANCHOR_HEX],
    ]
    for (const [network, anchor] of cases) {
      setAdr004GateOverride({ active: true, network })
      expect(adr004ChainAnchor(network)).toBe(anchor)
    }
  })
})

// ─── Gate override hook ─────────────────────────────────────────────────

describe('setAdr004GateOverride', () => {
  it('baseline without override: regtest is active by default', () => {
    setAdr004GateOverride(null)
    expect(adr004AnchorActive('regtest')).toBe(true)
    expect(adr004ChainAnchor('regtest')).toBe(REGTEST_CHAIN_ANCHOR_HEX)
  })

  it('set active=false: the override wins even on regtest (normally active)', () => {
    setAdr004GateOverride({ active: false, network: 'regtest' })
    expect(adr004AnchorActive('regtest')).toBe(false)
    expect(adr004ChainAnchor('regtest')).toBeNull()
    expect(adr004ForkId('regtest')).toBeNull()
  })

  it('set active=true: signatures anchor and pin the fork id, for the override network', () => {
    setAdr004GateOverride({ active: true, network: 'testnet' })
    // The gate ignores the wall clock while overridden
    expect(adr004AnchorActive('mainnet')).toBe(true)
    expect(adr004AnchorActive('regtest')).toBe(true)
    // The anchor resolves for the OVERRIDE network, not the argument
    expect(adr004ChainAnchor('mainnet')).toBe(TESTNET_CHAIN_ANCHOR_HEX)
    expect(adr004ChainAnchor('regtest')).toBe(TESTNET_CHAIN_ANCHOR_HEX)
    // An active gate pins the replay-protection fork id
    expect(adr004ForkId('regtest')).toBe(CHAIN_FORK_ID)
  })

  it('restore with null: normal gating returns (regtest active again)', () => {
    setAdr004GateOverride({ active: false, network: 'regtest' })
    expect(adr004AnchorActive('regtest')).toBe(false)
    setAdr004GateOverride(null)
    expect(adr004AnchorActive('regtest')).toBe(true)
    expect(adr004ChainAnchor('regtest')).toBe(REGTEST_CHAIN_ANCHOR_HEX)
    expect(adr004ForkId('regtest')).toBe(CHAIN_FORK_ID)
  })
})
