/**
 * The v1-to-v2 migration gate decisions (DEV-670), pure and unit testable.
 *
 * v1 presence is a stored seed phrase with the completion marker absent;
 * a migrated wallet or a fresh install carries the marker. The popup, the
 * background lifecycle detection, and the content script's vote gate all
 * read that one condition from here.
 */

/** The read-only v1 wallet values the migration screen summarizes */
export type MigrationSummary = {
  /** The stored wallet address, shown shortened */
  address: string
  /** The stored total balance, in satoshis */
  totalBalance: string
  /** Whether the instance registered with the Stewardship */
  registered: boolean
}

/** What a lifecycle detection run should do with the marker */
export type MigrationLifecycleAction = 'pending' | 'mark-completed' | 'noop'

/**
 * True when the stored state is an upgraded v1 wallet awaiting the gate:
 * a non-empty seed phrase with the completion marker absent.
 * @param hasSeedPhrase - Whether local:wallet:seedPhrase is non-empty
 * @param migrationCompleted - Whether local:migration:completed is set
 * @returns {boolean} Whether the migration gate must stand
 */
export const isV1MigrationPending = (
  hasSeedPhrase: boolean,
  migrationCompleted: boolean,
): boolean => hasSeedPhrase && !migrationCompleted

/**
 * The marker action for one lifecycle detection run. A pending v1 wallet
 * keeps the marker absent so the gate stays armed; any other state with
 * the marker absent is recorded completed so the gate never fires later.
 * @param hasSeedPhrase - Whether local:wallet:seedPhrase is non-empty
 * @param migrationCompleted - Whether local:migration:completed is set
 * @returns {MigrationLifecycleAction} Pending, mark-completed, or no-op
 */
export const migrationLifecycleAction = (
  hasSeedPhrase: boolean,
  migrationCompleted: boolean,
): MigrationLifecycleAction => {
  if (isV1MigrationPending(hasSeedPhrase, migrationCompleted)) {
    return 'pending'
  }
  return migrationCompleted ? 'noop' : 'mark-completed'
}
