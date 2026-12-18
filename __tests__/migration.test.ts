/**
 * Unit: the v1-to-v2 migration gate decisions and summary rows (DEV-670).
 *
 * The gate condition is one rule shared by the popup surface, the
 * background lifecycle detection, and the content script's vote gate:
 * v1 presence is a stored seed phrase with the completion marker absent.
 * A migrated or fresh-installed wallet carries the marker. The migration
 * screen's summary rows are pure derivations of the read-only v1 values
 * and the screen state.
 */
import { describe, it, expect } from 'vitest'
import {
  isV1MigrationPending,
  migrationLifecycleAction,
} from '@/entrypoints/background/modules/migration'
import type { MigrationSummary } from '@/entrypoints/background/modules/migration'
import {
  MIGRATION_DONE_DELAY_MS,
  migrationSummaryRows,
} from '@/entrypoints/popup/migration/state'

/** The characterization address from the BIP44 vectors */
const ADDRESS = 'lotus_16PSJQrF8xbn6NmvRVM9sD12HvsyuQjLQNkQN6UG1'
/** The shortened display form the popup shares */
const SHORT_ADDRESS = 'lotus_16PSJQ…6UG1'
/** A funded v1 wallet: 12,480 XPI */
const SUMMARY: MigrationSummary = {
  address: ADDRESS,
  totalBalance: '12480000000',
  registered: true,
}

describe('isV1MigrationPending', () => {
  it('flags a stored seed phrase when the marker is absent', () => {
    expect(isV1MigrationPending(true, false)).toBe(true)
  })

  it('treats a marked wallet as migrated or fresh-installed', () => {
    expect(isV1MigrationPending(true, true)).toBe(false)
  })

  it('never flags a walletless state, marker or not', () => {
    expect(isV1MigrationPending(false, false)).toBe(false)
    expect(isV1MigrationPending(false, true)).toBe(false)
  })
})

describe('migrationLifecycleAction', () => {
  it('keeps the marker absent while a v1 wallet is pending', () => {
    expect(migrationLifecycleAction(true, false)).toBe('pending')
  })

  it('records the marker for a non-v1 state without one', () => {
    expect(migrationLifecycleAction(false, false)).toBe('mark-completed')
  })

  it('does nothing once the marker is present', () => {
    expect(migrationLifecycleAction(true, true)).toBe('noop')
    expect(migrationLifecycleAction(false, true)).toBe('noop')
  })
})

describe('migrationSummaryRows', () => {
  it('lists the four rows of what moves while the gate stands', () => {
    const rows = migrationSummaryRows(SUMMARY, 'detected')
    expect(rows.map(row => row.term)).toEqual([
      'Wallet and balance',
      'Recovery phrase',
      'Registered instance',
      'Votes',
    ])
    expect(rows[0]).toMatchObject({
      value: '12,480 XPI',
      numeric: true,
      subline: SHORT_ADDRESS,
    })
    expect(rows[1]).toMatchObject({ value: 'Included' })
    expect(rows[2]).toMatchObject({ value: 'Registered', tone: 'success' })
    expect(rows[3]).toMatchObject({ value: 'On chain' })
  })

  it('keeps the four rows through migrating and failed', () => {
    expect(migrationSummaryRows(SUMMARY, 'migrating').map(r => r.term)).toEqual(
      migrationSummaryRows(SUMMARY, 'detected').map(r => r.term),
    )
    expect(migrationSummaryRows(SUMMARY, 'failed').map(r => r.term)).toEqual(
      migrationSummaryRows(SUMMARY, 'detected').map(r => r.term),
    )
  })

  it('drops the recovery phrase on the done frame and lists what moved', () => {
    const rows = migrationSummaryRows(SUMMARY, 'done')
    expect(rows.map(row => row.term)).toEqual([
      'Wallet and balance',
      'Registered instance',
      'Votes',
    ])
    expect(rows[0]).toMatchObject({
      value: '12,480 XPI',
      subline: SHORT_ADDRESS,
    })
  })

  it('names an unregistered instance plainly without the success role', () => {
    const rows = migrationSummaryRows(
      { ...SUMMARY, registered: false },
      'detected',
    )
    expect(rows[2]).toMatchObject({ value: 'Not registered' })
    expect(rows[2]?.tone).toBeUndefined()
  })

  it('omits the address subline when the stored address is empty', () => {
    const rows = migrationSummaryRows({ ...SUMMARY, address: '' }, 'detected')
    expect(rows[0]?.subline).toBeUndefined()
  })

  it('keeps every rendered value free of em and en dashes', () => {
    for (const status of ['detected', 'migrating', 'done', 'failed'] as const) {
      for (const row of migrationSummaryRows(SUMMARY, status)) {
        expect(row.term).not.toMatch(/[—–]/)
        expect(row.value).not.toMatch(/[—–]/)
      }
    }
  })

  it('holds the done frame briefly before handing off to the glance', () => {
    expect(MIGRATION_DONE_DELAY_MS).toBeGreaterThan(0)
  })
})
