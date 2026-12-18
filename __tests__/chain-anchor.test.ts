/**
 * The chain-anchor gate: stored-MTP signal, offline fallback, and the two
 * activation instants per network (DEV-507 / DEV-520 / DEV-669)
 *
 * Each send resolves two gates against two instants — the fork id
 * (replay protection) and the chain anchor (split-marker rule). The
 * primary signal is the stored median-time-past: chronik serves the
 * node-computed MTP per block, the wallet manager holds the RAM copy
 * (refreshed on BlockConnected and by the init/reconnect/disconnect
 * resyncs), and the gate reads it with no network round-trip and no
 * client-side median. The offline fallback is wall clock past the
 * instant plus 2 hours, and only the fallback carries the margin.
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

import { describe, it, expect, afterEach } from 'vitest'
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
  networkChainAnchor,
  networkForkId,
  setChainAnchorGateOverride,
  setChainAnchorTipStateSource,
  type ChainAnchorNetwork,
  type ChainAnchorTipState,
} from '@/utils/chain-anchor'

// ─── Fixtures ───────────────────────────────────────────────────────────

/** A stored tip block state whose node-served MTP is exactly `mtp`. */
function storedTip(mtp: number, height = 1_500_000): ChainAnchorTipState {
  return {
    tipHash: `tip-${mtp}`,
    tipHeight: height,
    // The tip's own timestamp sits above its median by construction
    tipTimestamp: mtp + 5,
    medianTimestamp: mtp,
  }
}

/** A source getter over one stored tip state, with an optional read counter. */
function sourceFor(
  tip: ChainAnchorTipState | null,
  reads?: { count: number },
): () => ChainAnchorTipState | null {
  return () => {
    if (reads) reads.count++
    return tip
  }
}

/** Deterministic "now": far past the 2-hour offline margin. */
const NOW = TESTNET_SPLIT_MARKER_ACTIVATION_TIME + 24 * 60 * 60

afterEach(() => {
  setChainAnchorGateOverride(null)
  setChainAnchorTipStateSource(null)
})

// ─── The stored-MTP read (DEV-669: storage-backed, no network) ──────────

describe('chainAnchorMtp reads the stored tip block state', () => {
  it('returns the node-served median-time-past exactly (no client-side median)', async () => {
    setChainAnchorTipStateSource(sourceFor(storedTip(1_700_000_000)))
    expect(await chainAnchorMtp('testnet')).toBe(1_700_000_000)
    expect(await chainAnchorMtp('mainnet')).toBe(1_700_000_000)
  })

  it('reads the RAM copy fresh on every call (no per-tip cache, no reset hook)', async () => {
    const tip = storedTip(1_700_000_000)
    const reads = { count: 0 }
    setChainAnchorTipStateSource(sourceFor(tip, reads))
    expect(await chainAnchorMtp('testnet')).toBe(1_700_000_000)
    // The manager refreshes the stored value (e.g. a BlockConnected
    // write); the next gate call picks it up with no cache to clear
    tip.medianTimestamp = 1_700_000_002
    expect(await chainAnchorMtp('testnet')).toBe(1_700_000_002)
    expect(reads.count).toBe(2)
  })

  it('throws with no source wired (caller decides how to degrade)', async () => {
    setChainAnchorTipStateSource(null)
    await expect(chainAnchorMtp('testnet')).rejects.toThrow()
  })

  it('throws when no block state exists at all (fresh wallet)', async () => {
    setChainAnchorTipStateSource(sourceFor(null))
    await expect(chainAnchorMtp('testnet')).rejects.toThrow()
  })
})

// ─── Per-network activation instants ────────────────────────────────────

describe('per-network fork-id instants', () => {
  it('testnet fork id is ACTIVE at MTP >= 1796071800 (stored node-served MTP)', async () => {
    setChainAnchorTipStateSource(
      sourceFor(storedTip(TESTNET_REPLAY_PROTECTION_ACTIVATION_TIME)),
    )
    expect(await forkIdActive('testnet', NOW)).toBe(true)
    // One sample past the instant flips the gate: MTP is exact
    setChainAnchorTipStateSource(
      sourceFor(storedTip(TESTNET_REPLAY_PROTECTION_ACTIVATION_TIME - 1)),
    )
    expect(await forkIdActive('testnet', NOW)).toBe(false)
  })

  it('mainnet fork id activates at 1797886200', async () => {
    setChainAnchorTipStateSource(
      sourceFor(storedTip(SPLIT_MARKER_ACTIVATION_TIME)),
    )
    expect(await forkIdActive('mainnet', NOW)).toBe(true)
    setChainAnchorTipStateSource(
      sourceFor(storedTip(SPLIT_MARKER_ACTIVATION_TIME - 1)),
    )
    expect(await forkIdActive('mainnet', NOW)).toBe(false)
  })
})

describe('per-network chain-anchor instants', () => {
  it('testnet chain anchor is ACTIVE at MTP >= 1796849400', async () => {
    setChainAnchorTipStateSource(
      sourceFor(storedTip(TESTNET_SPLIT_MARKER_ACTIVATION_TIME)),
    )
    expect(await chainAnchorRuleActive('testnet', NOW)).toBe(true)
    setChainAnchorTipStateSource(
      sourceFor(storedTip(TESTNET_SPLIT_MARKER_ACTIVATION_TIME - 1)),
    )
    expect(await chainAnchorRuleActive('testnet', NOW)).toBe(false)
  })

  it('mainnet chain anchor activates at 1797886200', async () => {
    setChainAnchorTipStateSource(
      sourceFor(storedTip(SPLIT_MARKER_ACTIVATION_TIME)),
    )
    expect(await chainAnchorRuleActive('mainnet', NOW)).toBe(true)
    setChainAnchorTipStateSource(
      sourceFor(storedTip(SPLIT_MARKER_ACTIVATION_TIME - 1)),
    )
    expect(await chainAnchorRuleActive('mainnet', NOW)).toBe(false)
  })

  it('regtest is active by default (rides the node activation flags)', async () => {
    // No chain-state source wired at all: regtest does not need one
    expect(await chainAnchorRuleActive('regtest', 0)).toBe(true)
    expect(await forkIdActive('regtest', 0)).toBe(true)
  })
})

// ─── Margin only on the offline fallback ────────────────────────────────

describe('offline fallback (no block state)', () => {
  it('falls back to wall clock past the instant plus the 2-hour margin', async () => {
    setChainAnchorTipStateSource(null)
    const instant = TESTNET_SPLIT_MARKER_ACTIVATION_TIME
    // Within the margin: inactive, even though wall clock is past the instant
    expect(await chainAnchorRuleActive('testnet', instant + 2 * 60 * 60 - 1)).toBe(false)
    // Past the margin: active
    expect(await chainAnchorRuleActive('testnet', instant + 2 * 60 * 60)).toBe(true)
    expect(await forkIdActive('testnet', TESTNET_REPLAY_PROTECTION_ACTIVATION_TIME + 2 * 60 * 60)).toBe(true)
  })

  it('degrades to the fallback when the source reports no block state (fresh wallet)', async () => {
    setChainAnchorTipStateSource(sourceFor(null))
    const instant = TESTNET_REPLAY_PROTECTION_ACTIVATION_TIME
    expect(await forkIdActive('testnet', instant + 2 * 60 * 60)).toBe(true)
    expect(await forkIdActive('testnet', instant + 2 * 60 * 60 - 1)).toBe(false)
  })

  it('the fallback never flips the gate early on mainnet', async () => {
    setChainAnchorTipStateSource(null)
    expect(await chainAnchorRuleActive('mainnet', SPLIT_MARKER_ACTIVATION_TIME + 2 * 60 * 60 - 1)).toBe(false)
    expect(await chainAnchorRuleActive('mainnet', SPLIT_MARKER_ACTIVATION_TIME + 2 * 60 * 60)).toBe(true)
  })
})

describe('MTP signal carries no margin', () => {
  it('active exactly at the instant even though the wall clock is not past the fallback margin', async () => {
    setChainAnchorTipStateSource(
      sourceFor(storedTip(TESTNET_SPLIT_MARKER_ACTIVATION_TIME)),
    )
    // Wall clock still inside the fallback margin — irrelevant to the MTP signal
    expect(
      await chainAnchorRuleActive('testnet', TESTNET_SPLIT_MARKER_ACTIVATION_TIME + 60),
    ).toBe(true)
  })

  it('stale-backend safety: MTP below the instant means INACTIVE, whatever the wall clock says', async () => {
    // Wall clock far past both instants; the stored value sits in the
    // testnet window (past the fork-id instant, just below the anchor
    // instant), so the stale stored tip keeps the anchor INACTIVE
    setChainAnchorTipStateSource(
      sourceFor(storedTip(TESTNET_SPLIT_MARKER_ACTIVATION_TIME - 1000)),
    )
    expect(await chainAnchorRuleActive('testnet', NOW)).toBe(false)
    expect(await networkChainAnchor('testnet', NOW)).toBeNull()
    // The fork-id gate, whose instant is earlier, is already active
    expect(await networkForkId('testnet', NOW)).toBe(CHAIN_FORK_ID)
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
    setChainAnchorTipStateSource(sourceFor(storedTip(0))) // genesis tip, MTP 0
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
    setChainAnchorTipStateSource(
      sourceFor(storedTip(TESTNET_REPLAY_PROTECTION_ACTIVATION_TIME + 1)),
    )
    expect(await forkIdActive('testnet', NOW)).toBe(true)
    expect(await networkForkId('testnet', NOW)).toBe(CHAIN_FORK_ID)
    expect(await chainAnchorRuleActive('testnet', NOW)).toBe(false)
    expect(await networkChainAnchor('testnet', NOW)).toBeNull()
  })

  it('past both testnet instants: fork id and anchor both active', async () => {
    setChainAnchorTipStateSource(
      sourceFor(storedTip(TESTNET_SPLIT_MARKER_ACTIVATION_TIME + 1)),
    )
    expect(await networkForkId('testnet', NOW)).toBe(CHAIN_FORK_ID)
    expect(await networkChainAnchor('testnet', NOW)).toBe(TESTNET_CHAIN_ANCHOR_HEX)
  })

  it('before both testnet instants: neither active (SDK auto policy in charge)', async () => {
    setChainAnchorTipStateSource(
      sourceFor(storedTip(TESTNET_REPLAY_PROTECTION_ACTIVATION_TIME - 1)),
    )
    expect(await networkForkId('testnet', NOW)).toBeNull()
    expect(await networkChainAnchor('testnet', NOW)).toBeNull()
  })
})
