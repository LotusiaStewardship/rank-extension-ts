/**
 * The chain-anchor gate: MTP signal, offline fallback, and the two
 * activation instants per network (DEV-507 / DEV-520)
 *
 * Each send resolves two gates against two instants — the fork id
 * (replay protection) and the chain anchor (split-marker rule). The
 * primary signal is the client-computed median of the last 11 block
 * timestamps, exactly lotusd's MTP; the offline fallback is wall clock
 * past the instant plus 2 hours, and only the fallback carries the
 * margin.
 *
 * The instants pinned here are the SDK's chain constants:
 * - fork id: mainnet 1797886200, testnet 1796071800 (21 days early)
 * - chain anchor: mainnet 1797886200, testnet 1796849400 (12 days early)
 *
 * On testnet the two gates split apart: between MTP 1796071800 and
 * 1796849400 signatures must pin the fork id yet stay unanchored — that
 * window is asserted explicitly.
 *
 * Reference: utils/chain-anchor.ts
 * Reference: xpi-ts lib/bitcore/chain.ts
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import {
  CHAIN_FORK_ID,
  MAINNET_CHAIN_ANCHOR_HEX,
  REGTEST_CHAIN_ANCHOR_HEX,
  SPLIT_MARKER_ACTIVATION_TIME,
  TESTNET_CHAIN_ANCHOR_HEX,
  TESTNET_REPLAY_PROTECTION_ACTIVATION_TIME,
  TESTNET_SPLIT_MARKER_ACTIVATION_TIME,
} from 'xpi-ts/lib/bitcore'
import {
  chainAnchorMtp,
  chainAnchorRuleActive,
  forkIdActive,
  medianTimePastFromBlockTimes,
  networkChainAnchor,
  networkForkId,
  resetChainAnchorMtpCache,
  setChainAnchorGateOverride,
  setChainAnchorTipProvider,
  type ChainAnchorNetwork,
  type ChainAnchorTipProvider,
} from '@/utils/chain-anchor'

// ─── Fixtures ───────────────────────────────────────────────────────────

/** A fake chronik serving one fixed tip: the gate's whole tip surface. */
function fakeProvider(
  tip: { hash: string; height: number; timestamps: number[] },
  calls?: { blockchainInfo: number; blocks: number },
): ChainAnchorTipProvider {
  return {
    async blockchainInfo() {
      if (calls) calls.blockchainInfo++
      return { tipHash: tip.hash, tipHeight: tip.height }
    },
    async blocks(startHeight: number, endHeight: number) {
      if (calls) calls.blocks++
      expect(endHeight).toBe(tip.height)
      expect(startHeight).toBe(Math.max(0, tip.height - 10))
      const span = endHeight - startHeight + 1
      return tip.timestamps.slice(0, span).map(timestamp => ({
        timestamp: String(timestamp),
      }))
    },
  }
}

/** A tip whose 11-block median is exactly `mtp`. */
function tipWithMtp(mtp: number, height = 1_500_000) {
  return {
    hash: `tip-${mtp}`,
    height,
    timestamps: [
      mtp - 5, mtp - 4, mtp - 3, mtp - 2, mtp - 1,
      mtp, mtp + 1, mtp + 2, mtp + 3, mtp + 4, mtp + 5,
    ],
  }
}

/** Deterministic "now": far past the 2-hour offline margin. */
const NOW = TESTNET_SPLIT_MARKER_ACTIVATION_TIME + 24 * 60 * 60

beforeEach(() => {
  resetChainAnchorMtpCache()
})

afterEach(() => {
  setChainAnchorGateOverride(null)
  setChainAnchorTipProvider(null)
})

// ─── Median-time-past computation ───────────────────────────────────────

describe('medianTimePastFromBlockTimes', () => {
  it('takes the exact 6th of 11 sorted samples (lotusd formula)', () => {
    // Sorted input: median is the 6th
    expect(medianTimePastFromBlockTimes([10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20])).toBe(15)
  })

  it('sorts unsorted input before taking the median', () => {
    // The same 11 samples, unsorted: still the 6th of the sorted list
    expect(medianTimePastFromBlockTimes([20, 13, 17, 10, 19, 15, 11, 18, 12, 16, 14])).toBe(15)
  })

  it('rounds the middle index up for even counts (pmedian[n/2])', () => {
    expect(medianTimePastFromBlockTimes([10, 20])).toBe(20)
    expect(medianTimePastFromBlockTimes([30, 10, 40, 20])).toBe(30)
  })

  it('works over fewer than 11 samples (young chains)', () => {
    expect(medianTimePastFromBlockTimes([42])).toBe(42)
    expect(medianTimePastFromBlockTimes([1, 2, 3])).toBe(2)
  })

  it('rejects an empty sample list', () => {
    expect(() => medianTimePastFromBlockTimes([])).toThrow()
  })
})

// ─── Per-network activation instants ────────────────────────────────────

describe('per-network fork-id instants', () => {
  it('testnet fork id is ACTIVE at MTP >= 1796071800 (computed from block timestamps)', async () => {
    setChainAnchorTipProvider(fakeProvider(tipWithMtp(TESTNET_REPLAY_PROTECTION_ACTIVATION_TIME)))
    expect(await forkIdActive('testnet', NOW)).toBe(true)
    // One sample past the instant flips the gate: MTP is exact
    setChainAnchorTipProvider(fakeProvider(tipWithMtp(TESTNET_REPLAY_PROTECTION_ACTIVATION_TIME - 1)))
    resetChainAnchorMtpCache()
    expect(await forkIdActive('testnet', NOW)).toBe(false)
  })

  it('mainnet fork id activates at 1797886200', async () => {
    setChainAnchorTipProvider(fakeProvider(tipWithMtp(SPLIT_MARKER_ACTIVATION_TIME)))
    expect(await forkIdActive('mainnet', NOW)).toBe(true)
    setChainAnchorTipProvider(fakeProvider(tipWithMtp(SPLIT_MARKER_ACTIVATION_TIME - 1)))
    resetChainAnchorMtpCache()
    expect(await forkIdActive('mainnet', NOW)).toBe(false)
  })
})

describe('per-network chain-anchor instants', () => {
  it('testnet chain anchor is ACTIVE at MTP >= 1796849400', async () => {
    setChainAnchorTipProvider(fakeProvider(tipWithMtp(TESTNET_SPLIT_MARKER_ACTIVATION_TIME)))
    expect(await chainAnchorRuleActive('testnet', NOW)).toBe(true)
    setChainAnchorTipProvider(fakeProvider(tipWithMtp(TESTNET_SPLIT_MARKER_ACTIVATION_TIME - 1)))
    resetChainAnchorMtpCache()
    expect(await chainAnchorRuleActive('testnet', NOW)).toBe(false)
  })

  it('mainnet chain anchor activates at 1797886200', async () => {
    setChainAnchorTipProvider(fakeProvider(tipWithMtp(SPLIT_MARKER_ACTIVATION_TIME)))
    expect(await chainAnchorRuleActive('mainnet', NOW)).toBe(true)
    setChainAnchorTipProvider(fakeProvider(tipWithMtp(SPLIT_MARKER_ACTIVATION_TIME - 1)))
    resetChainAnchorMtpCache()
    expect(await chainAnchorRuleActive('mainnet', NOW)).toBe(false)
  })

  it('regtest is active by default (rides the node activation flags)', async () => {
    // No tip provider wired at all: regtest does not need one
    expect(await chainAnchorRuleActive('regtest', 0)).toBe(true)
    expect(await forkIdActive('regtest', 0)).toBe(true)
  })
})

// ─── Margin only on the offline fallback ────────────────────────────────

describe('offline fallback (no chronik)', () => {
  it('falls back to wall clock past the instant plus the 2-hour margin', async () => {
    setChainAnchorTipProvider(null)
    const instant = TESTNET_SPLIT_MARKER_ACTIVATION_TIME
    // Within the margin: inactive, even though wall clock is past the instant
    expect(await chainAnchorRuleActive('testnet', instant + 2 * 60 * 60 - 1)).toBe(false)
    // Past the margin: active
    expect(await chainAnchorRuleActive('testnet', instant + 2 * 60 * 60)).toBe(true)
    expect(await forkIdActive('testnet', TESTNET_REPLAY_PROTECTION_ACTIVATION_TIME + 2 * 60 * 60)).toBe(true)
  })

  it('degrades to the fallback when chronik throws', async () => {
    setChainAnchorTipProvider({
      blockchainInfo: () => Promise.reject(new Error('chronik down')),
      blocks: () => Promise.reject(new Error('chronik down')),
    })
    const instant = TESTNET_REPLAY_PROTECTION_ACTIVATION_TIME
    expect(await forkIdActive('testnet', instant + 2 * 60 * 60)).toBe(true)
    expect(await forkIdActive('testnet', instant + 2 * 60 * 60 - 1)).toBe(false)
  })

  it('the fallback never flips the gate early on mainnet', async () => {
    setChainAnchorTipProvider(null)
    expect(await chainAnchorRuleActive('mainnet', SPLIT_MARKER_ACTIVATION_TIME + 2 * 60 * 60 - 1)).toBe(false)
    expect(await chainAnchorRuleActive('mainnet', SPLIT_MARKER_ACTIVATION_TIME + 2 * 60 * 60)).toBe(true)
  })
})

describe('MTP signal carries no margin', () => {
  it('active exactly at the instant even though the wall clock is not past the fallback margin', async () => {
    setChainAnchorTipProvider(fakeProvider(tipWithMtp(TESTNET_SPLIT_MARKER_ACTIVATION_TIME)))
    // Wall clock still inside the fallback margin — irrelevant to the MTP signal
    expect(
      await chainAnchorRuleActive('testnet', TESTNET_SPLIT_MARKER_ACTIVATION_TIME + 60),
    ).toBe(true)
  })

  it('stale-backend safety: MTP below the instant means INACTIVE, whatever the wall clock says', async () => {
    // Wall clock far past both instants; the tip's blocks sit in the
    // testnet window (past the fork-id instant, just below the anchor
    // instant), so the stale tip keeps the anchor INACTIVE
    setChainAnchorTipProvider(fakeProvider(tipWithMtp(TESTNET_SPLIT_MARKER_ACTIVATION_TIME - 1000)))
    expect(await chainAnchorRuleActive('testnet', NOW)).toBe(false)
    expect(await networkChainAnchor('testnet', NOW)).toBeNull()
    // The fork-id gate, whose instant is earlier, is already active
    expect(await networkForkId('testnet', NOW)).toBe(CHAIN_FORK_ID)
  })
})

// ─── MTP cache: recompute only when the tip changes ─────────────────────

describe('chainAnchorMtp cache', () => {
  it('caches per tip: the blocks fetch happens once while the tip is unchanged', async () => {
    const calls = { blockchainInfo: 0, blocks: 0 }
    setChainAnchorTipProvider(fakeProvider(tipWithMtp(1_700_000_000), calls))
    expect(await chainAnchorMtp('testnet')).toBe(1_700_000_000)
    expect(await chainAnchorMtp('testnet')).toBe(1_700_000_000)
    expect(calls.blockchainInfo).toBe(2)
    expect(calls.blocks).toBe(1)
  })

  it('recomputes when the tip advances', async () => {
    const calls = { blockchainInfo: 0, blocks: 0 }
    const tip = tipWithMtp(1_700_000_000)
    setChainAnchorTipProvider(fakeProvider(tip, calls))
    expect(await chainAnchorMtp('testnet')).toBe(1_700_000_000)
    tip.hash = 'tip-advanced'
    tip.height += 1
    tip.timestamps.push(tip.timestamps[10]! + 2)
    tip.timestamps.shift()
    expect(await chainAnchorMtp('testnet')).toBe(1_700_000_001)
    expect(calls.blocks).toBe(2)
  })

  it('caches independently per network', async () => {
    setChainAnchorTipProvider(fakeProvider(tipWithMtp(1_700_000_000)))
    expect(await chainAnchorMtp('testnet')).toBe(1_700_000_000)
    expect(await chainAnchorMtp('mainnet')).toBe(1_700_000_000)
    // Both resolved; the cache holds one entry each
  })

  it('throws with no provider wired (caller decides how to degrade)', async () => {
    setChainAnchorTipProvider(null)
    await expect(chainAnchorMtp('testnet')).rejects.toThrow()
  })
})

// ─── Chain anchor constants per network ─────────────────────────────────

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

  it('networkChainAnchor resolves the right anchor per network under an active override', async () => {
    const cases: Array<[ChainAnchorNetwork, string]> = [
      ['mainnet', MAINNET_CHAIN_ANCHOR_HEX],
      ['testnet', TESTNET_CHAIN_ANCHOR_HEX],
      ['regtest', REGTEST_CHAIN_ANCHOR_HEX],
    ]
    for (const [network, anchor] of cases) {
      setChainAnchorGateOverride({ active: true, network })
      expect(await networkChainAnchor(network)).toBe(anchor)
    }
  })
})

// ─── Override hook ──────────────────────────────────────────────────────

describe('setChainAnchorGateOverride', () => {
  it('baseline without override: regtest is active by default', async () => {
    setChainAnchorGateOverride(null)
    expect(await chainAnchorRuleActive('regtest')).toBe(true)
    expect(await networkChainAnchor('regtest')).toBe(REGTEST_CHAIN_ANCHOR_HEX)
    expect(await networkForkId('regtest')).toBe(CHAIN_FORK_ID)
  })

  it('set active=false: the override wins even on regtest (normally active)', async () => {
    setChainAnchorGateOverride({ active: false, network: 'regtest' })
    expect(await chainAnchorRuleActive('regtest')).toBe(false)
    expect(await networkChainAnchor('regtest')).toBeNull()
    expect(await networkForkId('regtest')).toBeNull()
  })

  it('the override wins over an MTP that says inactive', async () => {
    setChainAnchorTipProvider(fakeProvider(tipWithMtp(0))) // genesis tip, MTP 0
    expect(await networkChainAnchor('mainnet', NOW)).toBeNull()
    setChainAnchorGateOverride({ active: true, network: 'testnet' })
    expect(await networkChainAnchor('mainnet', NOW)).toBe(TESTNET_CHAIN_ANCHOR_HEX)
    expect(await networkForkId('mainnet', NOW)).toBe(CHAIN_FORK_ID)
  })

  it('set active=true: signatures anchor and pin the fork id, for the override network', async () => {
    setChainAnchorGateOverride({ active: true, network: 'testnet' })
    // The gate ignores the MTP signal while overridden
    expect(await chainAnchorRuleActive('mainnet')).toBe(true)
    expect(await chainAnchorRuleActive('regtest')).toBe(true)
    // The anchor resolves for the OVERRIDE network, not the argument
    expect(await networkChainAnchor('mainnet')).toBe(TESTNET_CHAIN_ANCHOR_HEX)
    expect(await networkChainAnchor('regtest')).toBe(TESTNET_CHAIN_ANCHOR_HEX)
    // An active gate pins the replay-protection fork id
    expect(await networkForkId('regtest')).toBe(CHAIN_FORK_ID)
  })

  it('restore with null: normal gating returns (regtest active again)', async () => {
    setChainAnchorGateOverride({ active: false, network: 'regtest' })
    expect(await chainAnchorRuleActive('regtest')).toBe(false)
    setChainAnchorGateOverride(null)
    expect(await chainAnchorRuleActive('regtest')).toBe(true)
    expect(await networkChainAnchor('regtest')).toBe(REGTEST_CHAIN_ANCHOR_HEX)
    expect(await networkForkId('regtest')).toBe(CHAIN_FORK_ID)
  })
})

// ─── The two gates pick fork id and anchor independently ────────────────

describe('send-path gate resolution (fork id + anchor per the two instants)', () => {
  it('testnet window: fork id ACTIVE while the chain anchor is still INACTIVE', async () => {
    // MTP between the testnet fork-id instant (1796071800) and the
    // testnet chain-anchor instant (1796849400) — the window the old
    // single-instant gate could not express
    setChainAnchorTipProvider(
      fakeProvider(tipWithMtp(TESTNET_REPLAY_PROTECTION_ACTIVATION_TIME + 1)),
    )
    expect(await forkIdActive('testnet', NOW)).toBe(true)
    expect(await networkForkId('testnet', NOW)).toBe(CHAIN_FORK_ID)
    expect(await chainAnchorRuleActive('testnet', NOW)).toBe(false)
    expect(await networkChainAnchor('testnet', NOW)).toBeNull()
  })

  it('past both testnet instants: fork id and anchor both active', async () => {
    setChainAnchorTipProvider(fakeProvider(tipWithMtp(TESTNET_SPLIT_MARKER_ACTIVATION_TIME + 1)))
    expect(await networkForkId('testnet', NOW)).toBe(CHAIN_FORK_ID)
    expect(await networkChainAnchor('testnet', NOW)).toBe(TESTNET_CHAIN_ANCHOR_HEX)
  })

  it('before both testnet instants: neither active (SDK auto policy in charge)', async () => {
    setChainAnchorTipProvider(fakeProvider(tipWithMtp(TESTNET_REPLAY_PROTECTION_ACTIVATION_TIME - 1)))
    expect(await networkForkId('testnet', NOW)).toBeNull()
    expect(await networkChainAnchor('testnet', NOW)).toBeNull()
  })
})
