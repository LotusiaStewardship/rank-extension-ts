/**
 * The panel pages' v1 migration gate (DEV-764): every wallet-touching
 * page reads migrationStore.needsMigration() before mounting its wallet
 * reads or accepting an action, and follows the marker while open so a
 * completed migration unlocks the page in place. A failed read keeps the
 * gate armed.
 */
import { onBeforeUnmount, onMounted, shallowRef } from 'vue'
import type { ShallowRef } from 'vue'
import type { Unwatch } from 'wxt/utils/storage'
import { migrationStore } from '@/entrypoints/background/stores/migration'
import {
  panelGateStateFromPending,
  type PanelGateState,
} from './panel-migration-gate'

/** The handle a panel surface uses to gate its render and actions */
export type PanelMigrationGate = {
  /** The surface's gate state: checking, pending, or ready */
  gate: ShallowRef<PanelGateState>
  /** Re-read the shared condition; true when a wallet action may proceed */
  canOperate: () => Promise<boolean>
}

/** Options for a panel surface's migration gate */
export type PanelMigrationGateOptions = {
  /** Runs once when the gate first reads ready, including after a marker lands */
  onReady?: () => void | Promise<void>
}

/**
 * Wire a panel surface to the shared migration condition.
 * @param options - The surface's ready callback
 * @returns {PanelMigrationGate} The gate state and the action guard
 */
export function usePanelMigrationGate(
  options: PanelMigrationGateOptions = {},
): PanelMigrationGate {
  const gate = shallowRef<PanelGateState>('checking')
  let markerUnwatch: Unwatch | undefined
  let disposed = false
  let readyStarted = false

  /**
   * Read the shared condition and update the gate state. A failed read
   * stays pending, the same fail-closed posture as the store's marker read.
   * @returns {Promise<PanelGateState>} The state the read produced
   */
  async function evaluate(): Promise<PanelGateState> {
    let pending: boolean
    try {
      pending = await migrationStore.needsMigration()
    } catch (e) {
      console.error('panel: failed to read the migration marker', e)
      pending = true
    }
    const next = panelGateStateFromPending(pending)
    if (!disposed) {
      gate.value = next
    }
    if (next === 'ready' && !disposed && !readyStarted) {
      readyStarted = true
      await options.onReady?.()
    }
    return next
  }

  /** The action guard: false while the migration is pending or unreadable */
  async function canOperate(): Promise<boolean> {
    return (await evaluate()) === 'ready'
  }

  onMounted(() => {
    markerUnwatch = migrationStore.completedStorageItem.watch(() => {
      void evaluate()
    })
    void evaluate()
  })
  onBeforeUnmount(() => {
    disposed = true
    markerUnwatch?.()
  })
  return { gate, canOperate }
}
