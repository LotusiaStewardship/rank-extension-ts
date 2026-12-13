/**
 * Chain-anchor gate: the split marker and the replay-protection fork id
 *
 * (The rules were specified as ADR 004; this module is named for the
 * mechanisms — chain anchor, fork id, split marker — not the spec.)
 *
 * The split marker rides the chain-anchor instant too, but in the other
 * direction from the signatures: before the instant a node rejects the -2
 * marker output outright (bad-txns-vout-negative — a negative output is
 * invalid until the marker rule recognizes it; observed live 2026-12-12,
 * DEV-557), and from the instant on a marker-less send is invalid
 * instead. Send paths therefore append the marker only while
 * {@link splitMarkerRequired} holds, resolved per send like the two
 * gates. (The earlier "valid on both sides" claim came from a regtest
 * rehearsal node with the activation flags on, where the marker rule is
 * always active; that is what DEV-450/456 verified.)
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
 * Signal 1 — client-computed median-time-past (primary): the gate fetches
 * the last 11 block timestamps from chronik and takes their median exactly
 * the way lotusd computes MTP (6th of 11 sorted), cached per tip so the
 * expensive part only recomputes when the tip advances. A stale tip can
 * only compute a LOWER MTP, which reports INACTIVE — the fail-loud
 * direction: an unanchored/unpinned send is rejected loudly by a node
 * whose rules are already active, never silently accepted by one whose
 * rules are not.
 *
 * Signal 2 — offline fallback: when chronik is unreachable, the gate falls
 * back to wall clock past the instant plus a 2-hour margin. Wall clock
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

/** How many recent block timestamps the MTP median uses (lotusd: 11). */
const MTP_BLOCK_SAMPLE_COUNT = 11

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
 * The minimal chronik surface the gate needs, so callers can pass any
 * chronik client and tests can pass a fake. Matches `ChronikClient`'s
 * `blockchainInfo`/`blocks` shapes (`BlockInfo.timestamp` is a string).
 */
export interface ChainAnchorTipProvider {
  blockchainInfo(): Promise<{ tipHash: string; tipHeight: number }>
  blocks(
    startHeight: number,
    endHeight: number,
  ): Promise<Array<{ timestamp: string }>>
}

/**
 * The chronik client the gate consults for tips. Wired once when the
 * background wallet module constructs its chronik client; unset means the
 * gate degrades to the offline wall-clock fallback.
 */
let tipProvider: ChainAnchorTipProvider | null = null

export function setChainAnchorTipProvider(
  provider: ChainAnchorTipProvider | null,
): void {
  tipProvider = provider
}

/**
 * lotusd's median-time-past over the last n block timestamps: sort them
 * and take the middle entry, rounding UP the index for even counts
 * (`pmedian[nCount/2]` with integer division; the 6th of 11 sorted
 * samples in the usual case). Accepts fewer than 11 samples for chains
 * shorter than that.
 */
export function medianTimePastFromBlockTimes(timestamps: number[]): number {
  if (timestamps.length === 0) {
    throw new Error(
      'medianTimePastFromBlockTimes: at least one block timestamp is required',
    )
  }
  const sorted = [...timestamps].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]!
}

/** The cached MTP for one network, valid for exactly one tip. */
interface MtpCacheEntry {
  tipHash: string
  tipHeight: number
  mtp: number
}

const mtpCache = new Map<ChainAnchorNetwork, MtpCacheEntry>()

/** Test/dev hook: drop the cached MTP so the next gate call recomputes. */
export function resetChainAnchorMtpCache(): void {
  mtpCache.clear()
}

/**
 * The current median-time-past for the network, computed from the tip
 * provider's last 11 blocks and cached per tip (recomputed only when the
 * tip changes). Throws when no provider is wired or chronik is
 * unreachable — callers decide how to degrade.
 */
export async function chainAnchorMtp(
  network: ChainAnchorNetwork,
): Promise<number> {
  if (!tipProvider) {
    throw new Error(
      'chain-anchor gate: no chronik tip provider is wired, cannot compute median time past',
    )
  }
  const info = await tipProvider.blockchainInfo()
  const cached = mtpCache.get(network)
  if (
    cached &&
    cached.tipHeight === info.tipHeight &&
    cached.tipHash === info.tipHash
  ) {
    return cached.mtp
  }
  const startHeight = Math.max(0, info.tipHeight - (MTP_BLOCK_SAMPLE_COUNT - 1))
  const blocks = await tipProvider.blocks(startHeight, info.tipHeight)
  const mtp = medianTimePastFromBlockTimes(
    blocks.map(block => Number(block.timestamp)),
  )
  mtpCache.set(network, {
    tipHash: info.tipHash,
    tipHeight: info.tipHeight,
    mtp,
  })
  return mtp
}

/**
 * Whether a gate whose activation instant is `instant` is active for the
 * network: the override wins first, regtest rides its per-node activation
 * flags (so the gate reports active by default there), then the
 * client-computed MTP decides exactly, and an unreachable chronik
 * degrades to the wall-clock fallback with the safety margin.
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
    // chronik unreachable/timed out: the conservative offline fallback.
    // Wall clock leads MTP, so the margin keeps this on the safe side of
    // the boundary; a wrong answer can only ever fail loud (the node
    // rejects the send), never lose funds.
    return nowSeconds >= instant + OFFLINE_FALLBACK_MARGIN_SECONDS
  }
}

/**
 * Whether the chain-anchor rules are active for the network: the node's
 * median time past has reached the split-marker activation instant. Send
 * paths commit the chain anchor only while this is true.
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
 * Whether the split-marker output is required on this network's sends:
 * the node's median time past has reached the split-marker activation
 * instant — the same instant that activates the chain-anchor rule.
 *
 * The marker is the third, mirrored gate direction: before the instant a
 * node rejects the -2 marker output (bad-txns-vout-negative), so send
 * paths append it only while this is true; from the instant on a
 * marker-less send is invalid instead. Like the anchor and fork id, this
 * resolves PER SEND from the SDK's per-network instants — never a
 * decision cached across the activation boundary.
 */
export async function splitMarkerRequired(
  network: ChainAnchorNetwork = 'mainnet',
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  const resolvedNetwork = gateOverride ? gateOverride.network : network
  return chainAnchorRuleActive(resolvedNetwork, nowSeconds)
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
