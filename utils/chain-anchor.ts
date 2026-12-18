/**
 * Chain-anchor gate: the split marker and the replay-protection fork id
 *
 * (The rules were specified as ADR 004; this module is named for the
 * mechanisms — chain anchor, fork id, split marker — not the spec.)
 *
 * The split marker is appended to a send only while the chain-anchor
 * rule is active (DEV-630): the pre-activation node rejects the
 * marker's negative-value output outright (bad-txns-vout-negative),
 * overturning the DEV-450/456 both-sides finding, so the wallet gates
 * the marker on the same instant this module resolves for the anchor.
 *
 * The signatures are different: an anchored signature (and a fork-id-pinned
 * one) fails before its rule activates and an unanchored one fails after,
 * so each send resolves TWO gates against TWO instants per network:
 *
 * - `forkIdActive` — the replay-protection fork id (2nd Kings boundary)
 * - `chainAnchorRuleActive` — the chain anchor (split-marker instant)
 *
 * The instants differ per network: on testnet the fork id activates 21 days
 * ahead of mainnet but the chain anchor only 12 days ahead, so between the
 * two thresholds testnet signatures pin the fork id yet stay unanchored.
 *
 * Signal 1 — the stored median-time-past (primary): chronik serves the
 * node-computed MTP per block (`blockDetails.medianTimestamp`, sourced
 * from bitcoind's `mediantime` header field), the wallet manager holds
 * the RAM copy refreshed on every BlockConnected (one REST fetch per
 * event) and by the init/reconnect/disconnect resync, and the gate reads
 * that stored value with NO network round-trip on a send. A stale stored
 * value can only sit BELOW the instant, which reports INACTIVE — the
 * fail-loud direction: an unanchored/unpinned send is rejected loudly by
 * a node whose rules are already active, never silently accepted by one
 * whose rules are not.
 *
 * Signal 2 — offline fallback: when no block state exists at all (nothing
 * stored or no source wired), the gate falls back to wall clock past the
 * instant plus a 2-hour margin. Wall clock
 * leads MTP, so this fallback — unlike the MTP signal — can be early as
 * well as late; the margin keeps it on the safe side of MTP's trail. It
 * still fails only in the loud direction: it either reports inactive (the
 * node may reject loudly) or active with the node's own validation still
 * the authority. It can never cause fund loss.
 *
 * The extension talks to mainnet only today (the single Chronik URL in
 * utils/constants), so call sites use the default network; the network
 * parameter and the override hook exist so regtest rehearsal and tests
 * can drive the same gate.
 *
 * Reference: lotusd/src/chainparams.cpp (splitMarkerActivationTime,
 * secondKingsActivationTime)
 * Reference: xpi-ts lib/bitcore/chain.ts (per-network activation instants)
 */

import {
  CHAIN_FORK_ID,
  MAINNET_CHAIN_ANCHOR_HEX,
  REPLAY_PROTECTION_ACTIVATION_TIME,
  REGTEST_CHAIN_ANCHOR_HEX,
  SPLIT_MARKER_ACTIVATION_TIME,
  TESTNET_CHAIN_ANCHOR_HEX,
  TESTNET_REPLAY_PROTECTION_ACTIVATION_TIME,
  TESTNET_SPLIT_MARKER_ACTIVATION_TIME,
} from 'xpi-ts/lib/bitcore'

/** A network with a distinct chain anchor constant. */
export type ChainAnchorNetwork = 'mainnet' | 'testnet' | 'regtest'

/** The networks whose gates resolve from constants (regtest rides overrides). */
type ScheduledNetwork = Exclude<ChainAnchorNetwork, 'regtest'>

/**
 * Fork-id (replay protection) activation per network, as median-time-past
 * thresholds. Values come from the SDK's chain constants — never re-hardcoded
 * here.
 */
const FORK_ID_ACTIVATION_TIMES: Record<ScheduledNetwork, number> = {
  mainnet: REPLAY_PROTECTION_ACTIVATION_TIME,
  testnet: TESTNET_REPLAY_PROTECTION_ACTIVATION_TIME,
}

/**
 * Chain-anchor (split-marker rule) activation per network, as
 * median-time-past thresholds. Values come from the SDK's chain constants.
 */
const CHAIN_ANCHOR_ACTIVATION_TIMES: Record<ScheduledNetwork, number> = {
  mainnet: SPLIT_MARKER_ACTIVATION_TIME,
  testnet: TESTNET_SPLIT_MARKER_ACTIVATION_TIME,
}

/**
 * How long past the activation instant the OFFLINE fallback requires the
 * wall clock to be. MTP is the median of the last 11 block timestamps, so
 * it trails wall clock by roughly a block interval, and block-production
 * jitter stretches that; two hours is comfortably beyond either. The
 * margin applies ONLY to this fallback — the MTP signal compares exactly.
 */
const OFFLINE_FALLBACK_MARGIN_SECONDS = 2 * 60 * 60

/**
 * Regtest/dev override hook for tests: pin both the gate state and the
 * network the anchor is resolved for, regardless of the MTP signal and the
 * wall clock. The override wins over everything, including MTP. `null`
 * restores normal gating.
 */
export interface ChainAnchorGateOverride {
  active: boolean
  network: ChainAnchorNetwork
}

let gateOverride: ChainAnchorGateOverride | null = null

export function setChainAnchorGateOverride(
  override: ChainAnchorGateOverride | null,
): void {
  gateOverride = override
}

/**
 * The stored tip block state the gate reads: tip height, hash, the
 * block's own timestamp, and chronik's node-served median-time-past.
 * This is the persisted chain state's tip-block shape; the wallet
 * manager holds the RAM copy and hands a getter to it here.
 */
export interface ChainAnchorTipState {
  tipHash: string
  tipHeight: number
  tipTimestamp: number
  medianTimestamp: number
}

/**
 * The getter for the wallet manager's RAM copy of the chain state. Wired
 * once when the background wallet module initializes; unset means the
 * gate degrades to the offline wall-clock fallback. The getter returns
 * `null` when no block state exists at all (a fresh wallet that has not
 * resynced yet), which degrades the same way.
 */
let tipStateSource: (() => ChainAnchorTipState | null) | null = null

export function setChainAnchorTipStateSource(
  source: (() => ChainAnchorTipState | null) | null,
): void {
  tipStateSource = source
}

/**
 * The current median-time-past for the network: chronik serves the
 * node-computed MTP per block, so this reads the stored tip value
 * directly — no network round-trip and no client-side median. Throws
 * when no source is wired or the source reports no block state; callers
 * decide how to degrade.
 */
export async function chainAnchorMtp(
  network: ChainAnchorNetwork,
): Promise<number> {
  if (!tipStateSource) {
    throw new Error(
      'chain-anchor gate: no chain-state source is wired, cannot read median time past',
    )
  }
  const tipState = tipStateSource()
  if (!tipState) {
    throw new Error(
      'chain-anchor gate: no stored block state exists yet, cannot read median time past',
    )
  }
  return tipState.medianTimestamp
}

/**
 * Whether a gate whose activation instant is `instant` is active for the
 * network: the override wins first, regtest rides its per-node activation
 * flags (so the gate reports active by default there), then the stored
 * node-served MTP decides exactly, and a missing block state degrades to
 * the wall-clock fallback with the safety margin.
 */
async function gateActive(
  network: ChainAnchorNetwork,
  instant: number,
  nowSeconds: number,
): Promise<boolean> {
  if (gateOverride) return gateOverride.active
  if (network === 'regtest') return true
  try {
    return (await chainAnchorMtp(network)) >= instant
  } catch {
    // No chain-state source wired, or no block state stored yet: the
    // conservative offline fallback. Wall clock leads MTP, so the margin
    // keeps this on the safe side of the boundary; a wrong answer can
    // only ever fail loud (the node rejects the send), never lose funds.
    return nowSeconds >= instant + OFFLINE_FALLBACK_MARGIN_SECONDS
  }
}

/**
 * Whether the chain-anchor rules are active for the network: the node's
 * median time past has reached the split-marker activation instant. Send
 * paths commit the chain anchor and append the split marker only while
 * this is true (the marker gate, DEV-630).
 */
export async function chainAnchorRuleActive(
  network: ChainAnchorNetwork = 'mainnet',
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  const instant =
    network === 'regtest' ? 0 : CHAIN_ANCHOR_ACTIVATION_TIMES[network]
  return gateActive(network, instant, nowSeconds)
}

/**
 * Whether the replay-protection fork-id rules are active for the network:
 * the node's median time past has reached the fork-id activation instant.
 * Send paths pin the fork id only while this is true.
 */
export async function forkIdActive(
  network: ChainAnchorNetwork = 'mainnet',
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  const instant =
    network === 'regtest' ? 0 : FORK_ID_ACTIVATION_TIMES[network]
  return gateActive(network, instant, nowSeconds)
}

/**
 * The chain anchor constant to commit to signatures for the network, or
 * `null` while the chain-anchor rules are still inactive (sign
 * unanchored).
 */
export async function networkChainAnchor(
  network: ChainAnchorNetwork = 'mainnet',
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<string | null> {
  const resolvedNetwork = gateOverride ? gateOverride.network : network
  if (!(await chainAnchorRuleActive(resolvedNetwork, nowSeconds))) return null
  if (resolvedNetwork === 'testnet') return TESTNET_CHAIN_ANCHOR_HEX
  if (resolvedNetwork === 'regtest') return REGTEST_CHAIN_ANCHOR_HEX
  return MAINNET_CHAIN_ANCHOR_HEX
}

/**
 * The fork id to commit signatures to while the replay-protection rules
 * are active for the network, or `null` to leave the SDK's automatic
 * policy in charge — which follows the mainnet instant and is correct
 * while the rules are inactive, but does not know about testnet's earlier
 * activation or a regtest node run with the activation flags.
 */
export async function networkForkId(
  network: ChainAnchorNetwork = 'mainnet',
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<number | null> {
  const resolvedNetwork = gateOverride ? gateOverride.network : network
  return (await forkIdActive(resolvedNetwork, nowSeconds))
    ? CHAIN_FORK_ID
    : null
}
