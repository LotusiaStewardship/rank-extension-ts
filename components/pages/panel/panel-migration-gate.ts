/**
 * The side panel's v1 migration gate (DEV-764): the shell and its
 * wallet-touching pages read the shared migrationStore condition before
 * mounting wallet reads or accepting an action. This module holds the
 * gate's copy and its pure state mapping so the surfaces and their tests
 * agree.
 */

/** The gate notice copy, in the content script's notice framing */
export const PANEL_MIGRATION_GATE_COPY = {
  /** The notice's accessible label */
  label: 'Migration pending',
  /** The mono eyebrow over the claim */
  eyebrow: 'v1 wallet',
  /** The plain claim: the condition and where the migration finishes */
  claim:
    'The wallet migration must finish before using the workspace. Finish it in the popup.',
} as const

/** The gate's three surface states: checking, pending, or ready to render */
export type PanelGateState = 'checking' | 'pending' | 'ready'

/**
 * Map the shared pending condition to the panel's gate state.
 * @param pending - Whether migrationStore.needsMigration() answered true
 * @returns {PanelGateState} Pending when the migration is owed, ready otherwise
 */
export const panelGateStateFromPending = (pending: boolean): PanelGateState =>
  pending ? 'pending' : 'ready'
