/**
 * Unit: the Overview page's seven-state resolution (DEV-631).
 *
 * The gate iterates the contract's SURFACE_STATES and proves each state is
 * reachable and named by the resolvers: the ledger region resolves
 * loading, offline, error, stale, empty, and ready, and the page resolves
 * the two notice states, unauthenticated and insufficient-funds, beside a
 * standing ledger. Stale needs a failed refresh with cached aggregates on
 * hand; the offline and error split follows the fetch failure kinds.
 */

import { describe, it, expect } from 'vitest'
import { SURFACE_STATES } from '@lotusia/ui'
import {
  resolveOverviewState,
  resolveLedgerRegionState,
  type OverviewFacts,
} from '@/components/pages/panel/overview-state'

/** The ready baseline: loaded, funded, registered, entries present, refresh clean */
const READY: OverviewFacts = {
  loading: false,
  hasEntries: true,
  registered: true,
  funded: true,
  refreshNetworkFailed: false,
  refreshApiFailed: false,
  hasCachedAggregates: true,
}

/** One contract state's facts, layered over the ready baseline */
function factsFor(state: (typeof SURFACE_STATES)[number]): OverviewFacts {
  switch (state) {
    case 'loading':
      return { ...READY, loading: true }
    case 'empty':
      return { ...READY, hasEntries: false, hasCachedAggregates: false }
    case 'error':
      return { ...READY, refreshApiFailed: true, hasCachedAggregates: false }
    case 'offline':
      return { ...READY, refreshNetworkFailed: true }
    case 'stale':
      return { ...READY, refreshApiFailed: true }
    case 'insufficient-funds':
      return { ...READY, funded: false }
    case 'unauthenticated':
      return { ...READY, registered: false }
  }
}

describe('resolveOverviewState', () => {
  it('is total over the contract: every state resolves to its own name', () => {
    for (const state of SURFACE_STATES) {
      expect(resolveOverviewState(factsFor(state))).toBe(state)
    }
  })

  it('resolves ready when nothing blocks', () => {
    expect(resolveOverviewState(READY)).toBe('ready')
  })

  it('ranks loading above everything', () => {
    for (const state of SURFACE_STATES) {
      if (state === 'loading') {
        continue
      }
      expect(resolveOverviewState({ ...factsFor(state), loading: true })).toBe(
        'loading',
      )
    }
  })

  it('ranks offline above the API failure', () => {
    expect(
      resolveOverviewState({
        ...READY,
        refreshNetworkFailed: true,
        refreshApiFailed: true,
      }),
    ).toBe('offline')
  })

  it('keeps the ledger standing under the notice states', () => {
    expect(resolveLedgerRegionState(factsFor('unauthenticated'))).toBe('ready')
    expect(resolveLedgerRegionState(factsFor('insufficient-funds'))).toBe(
      'ready',
    )
  })
})

describe('resolveLedgerRegionState', () => {
  it('is total over the data states, each to its own name', () => {
    for (const state of ['loading', 'empty', 'error', 'offline', 'stale'] as const) {
      expect(resolveLedgerRegionState(factsFor(state))).toBe(state)
    }
    expect(resolveLedgerRegionState(READY)).toBe('ready')
  })

  it('stales only when the failed refresh leaves cached aggregates', () => {
    expect(
      resolveLedgerRegionState({ ...READY, refreshApiFailed: true }),
    ).toBe('stale')
    expect(
      resolveLedgerRegionState({
        ...READY,
        refreshApiFailed: true,
        hasCachedAggregates: false,
      }),
    ).toBe('error')
  })

  it('an offline refresh reads offline even with cache on hand', () => {
    expect(
      resolveLedgerRegionState({
        ...READY,
        refreshNetworkFailed: true,
        hasCachedAggregates: true,
      }),
    ).toBe('offline')
  })
})
