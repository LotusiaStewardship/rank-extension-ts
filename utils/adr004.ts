/**
 * ADR 004 adoption gate: the split marker and the chain anchor
 *
 * The split marker is appended to every send unconditionally: a marker
 * transaction is valid on both sides of the activation boundary (verified
 * on DEV-450/456), so the extension emits it from the first release on
 * the 0.5.0 SDK.
 *
 * The chain anchor is different: an anchored signature fails before the
 * gate and an unanchored signature fails after it, so signatures carry
 * the anchor only once the ADR 004 rules are active for the network —
 * wall clock against the published activation instants, plus a 2-hour
 * safety margin. Activation is judged by median-time-past, which trails
 * wall clock on a producing chain, so the margin keeps anchored
 * signatures away from the boundary. The node's own validation stays the
 * authority; this gate only avoids producing pre-gate-invalid anchored
 * sends around the boundary.
 *
 * The extension talks to mainnet only today (the single Chronik URL in
 * utils/constants), so call sites use the default network; the network
 * parameter and the override hook exist so regtest rehearsal and tests
 * can drive the same gate.
 *
 * Reference: lotusd/src/chainparams.cpp (splitMarkerActivationTime)
 */

import {
  CHAIN_FORK_ID,
  MAINNET_CHAIN_ANCHOR_HEX,
  REGTEST_CHAIN_ANCHOR_HEX,
  TESTNET_CHAIN_ANCHOR_HEX,
} from 'xpi-ts/lib/bitcore'

/** A network with a distinct chain anchor constant. */
export type Adr004Network = 'mainnet' | 'testnet' | 'regtest'

/** Mainnet ADR 004 activation (MTP threshold): 2026-12-21 20:50 UTC. */
const MAINNET_ACTIVATION_TIME = 1797886200

/** Testnet ADR 004 activation (MTP threshold): 2026-12-09 20:50 UTC. */
const TESTNET_ACTIVATION_TIME = 1796849400

/**
 * Sign with the chain anchor only this long after the activation instant.
 * MTP is the median of the last 11 block timestamps, so it trails wall
 * clock by roughly a block interval, and block-production jitter
 * stretches that; two hours is comfortably beyond either.
 */
const ACTIVATION_MARGIN_SECONDS = 2 * 60 * 60

/**
 * Regtest/dev override hook for tests: pin both the gate state and the
 * network the anchor is resolved for, regardless of the wall clock.
 * `null` restores normal gating.
 */
let gateOverride: { active: boolean; network: Adr004Network } | null = null

export function setAdr004GateOverride(
  override: { active: boolean; network: Adr004Network } | null,
): void {
  gateOverride = override
}

/**
 * Whether the ADR 004 chain-anchor rules are active for the network at
 * the given time (defaults to now). On regtest the rules ride the
 * `-splitmarkeractivationtime` flag and tests control the instant, so the
 * gate reports active by default there.
 */
export function adr004AnchorActive(
  network: Adr004Network = 'mainnet',
  nowSeconds: number = Math.floor(Date.now() / 1000),
): boolean {
  if (gateOverride) return gateOverride.active
  if (network === 'regtest') return true
  const activationTime =
    network === 'testnet' ? TESTNET_ACTIVATION_TIME : MAINNET_ACTIVATION_TIME
  return nowSeconds >= activationTime + ACTIVATION_MARGIN_SECONDS
}

/**
 * The chain anchor constant to commit to signatures for the network, or
 * `null` while the ADR 004 rules are still inactive (sign unanchored).
 */
export function adr004ChainAnchor(
  network: Adr004Network = 'mainnet',
): string | null {
  const resolvedNetwork = gateOverride ? gateOverride.network : network
  if (!adr004AnchorActive(resolvedNetwork)) return null
  if (resolvedNetwork === 'testnet') return TESTNET_CHAIN_ANCHOR_HEX
  if (resolvedNetwork === 'regtest') return REGTEST_CHAIN_ANCHOR_HEX
  return MAINNET_CHAIN_ANCHOR_HEX
}

/**
 * The fork id to commit signatures to while the replay-protection rules
 * (ADR 003, activated at the same 2nd Kings instants as the ADR 004
 * rules on both networks) are active, or `null` to leave the SDK's
 * automatic policy in charge — which follows the mainnet instant and is
 * correct while the rules are inactive, but does not know about
 * testnet's earlier activation or a regtest node run with the
 * activation flags. The SDK's ForkIdPolicy documents pinning a number
 * for exactly those callers.
 */
export function adr004ForkId(network: Adr004Network = 'mainnet'): number | null {
  return adr004AnchorActive(network) ? CHAIN_FORK_ID : null
}
