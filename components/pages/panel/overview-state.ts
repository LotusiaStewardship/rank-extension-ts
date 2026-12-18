/**
 * The Overview page's seven-state composition (DEV-631).
 *
 * The Overview is one data-bearing surface, so it carries the seven-state
 * contract (`SURFACE_STATES` in `@lotusia/ui`): loading, empty, error,
 * offline, stale, insufficient-funds, and unauthenticated, with "ready" as
 * the absence of all of them. The page state is total over the contract:
 * registration and funding surface as the notices their contract tones
 * ask for (info and warning), and every other state swaps the ledger
 * region's rows for an `LStatePanel`. The ledger region resolves its own
 * state so a notice state never hides the ledger beneath it, which is the
 * composition the frames draw: notices and figures above, the ledger
 * region below. Both resolutions are total over the contract so a gate can
 * iterate `SURFACE_STATES` and prove each state renders.
 */
import type { SurfaceStateOrReady } from '@lotusia/ui'

/** The seven-state union plus "ready", re-exported for the pages' props. */
export type { SurfaceStateOrReady } from '@lotusia/ui'

/** The facts the two resolutions read; the page gathers these while loading. */
export type OverviewFacts = {
  /** True while the ledger, registration, and the first aggregate load are in flight. */
  loading: boolean
  /** True when the own-vote ledger holds at least one vote. */
  hasEntries: boolean
  /** True when the instance is registered with the Stewardship. */
  registered: boolean
  /** True when the spendable balance covers the vote amount. */
  funded: boolean
  /** True when the last refresh failed on the network (nothing arrived). */
  refreshNetworkFailed: boolean
  /** True when the last refresh failed inside the rank API (an error answer). */
  refreshApiFailed: boolean
  /** True when aggregates from an earlier refresh are on hand to show. */
  hasCachedAggregates: boolean
}

/**
 * The ledger region's state: which panel or row set the region renders.
 * The notice states never gate the region; registration and funding
 * render beside it.
 * @param facts - The loaded facts
 * @returns {SurfaceStateOrReady} The region's contract state
 */
export function resolveLedgerRegionState(
  facts: OverviewFacts,
): SurfaceStateOrReady {
  if (facts.loading) {
    return 'loading'
  }
  if (facts.refreshNetworkFailed) {
    return 'offline'
  }
  if (facts.refreshApiFailed) {
    return facts.hasCachedAggregates ? 'stale' : 'error'
  }
  if (!facts.hasEntries) {
    return 'empty'
  }
  return 'ready'
}

/**
 * The page's contract state: the first blocking condition wins, in the
 * order the frames present them. Loading, the refresh failures, and the
 * data states gate the ledger region; unauthenticated and
 * insufficient-funds render their notices and leave the region standing.
 * @param facts - The loaded facts
 * @returns {SurfaceStateOrReady} The page's contract state
 */
export function resolveOverviewState(facts: OverviewFacts): SurfaceStateOrReady {
  const region = resolveLedgerRegionState(facts)
  if (region !== 'ready') {
    return region
  }
  if (!facts.registered) {
    return 'unauthenticated'
  }
  if (!facts.funded) {
    return 'insufficient-funds'
  }
  return 'ready'
}
