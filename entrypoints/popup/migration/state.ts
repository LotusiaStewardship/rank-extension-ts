/**
 * The migration gate screen's pure state and copy helpers (DEV-670).
 *
 * The component renders the four approved states (detected, migrating,
 * done, failed); the row builder and the done handoff delay live here so
 * the rendered summary stays unit testable outside the browser.
 */
import type { MigrationSummary } from '@/entrypoints/background/modules/migration'
import { shortenAddress, toXpiFigure } from '@/entrypoints/popup/glance'

/** The four states the migration gate renders */
export type MigrationStatus = 'detected' | 'migrating' | 'done' | 'failed'

/** The brief pause that shows the done state before the glance takes over */
export const MIGRATION_DONE_DELAY_MS = 700

/** One summary row in the mono-figure inventory */
export type MigrationSummaryRow = {
  /** The row term */
  term: string
  /** The row value */
  value: string
  /** The value carries tabular figures */
  numeric?: boolean
  /** A quiet second line under the value (the shortened address) */
  subline?: string
  /** The value carries the success role */
  tone?: 'success'
}

/**
 * Build the summary rows for a state: the four rows of what moves while
 * the gate stands, and the three rows of what moved on the done frame.
 * The recovery phrase is v1 data already in place, the instance reports
 * its real registration flag, and the votes stay on chain (v1 keeps no
 * local vote history to count).
 * @param summary - The read-only v1 values the screen summarizes
 * @param status - The state the screen renders
 * @returns {MigrationSummaryRow[]} The rows in reading order
 */
export const migrationSummaryRows = (
  summary: MigrationSummary,
  status: MigrationStatus,
): MigrationSummaryRow[] => {
  const walletRow: MigrationSummaryRow = {
    term: 'Wallet and balance',
    value: `${toXpiFigure(summary.totalBalance)} XPI`,
    numeric: true,
    ...(summary.address ? { subline: shortenAddress(summary.address) } : {}),
  }
  const registeredRow: MigrationSummaryRow = {
    term: 'Registered instance',
    value: summary.registered ? 'Registered' : 'Not registered',
    ...(summary.registered ? { tone: 'success' as const } : {}),
  }
  const votesRow: MigrationSummaryRow = {
    term: 'Votes',
    value: 'On chain',
  }
  if (status === 'done') {
    return [walletRow, registeredRow, votesRow]
  }
  return [
    walletRow,
    { term: 'Recovery phrase', value: 'Included' },
    registeredRow,
    votesRow,
  ]
}
