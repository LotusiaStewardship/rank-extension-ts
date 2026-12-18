/**
 * The v1-to-v2 migration marker and read-only v1 summary (DEV-670).
 *
 * `local:migration:completed` is the one new key this gate adds: it
 * distinguishes a migrated or fresh-installed wallet from an upgraded v1
 * wallet. The migration screen writes it on Continue and onboarding
 * completion writes it too, so the gate never re-fires. Everything else
 * here only reads the existing v1 keys; no wallet or vote storage schema
 * changes (ADR-0003).
 */
import {
  isV1MigrationPending,
  type MigrationSummary,
} from '@/entrypoints/background/modules/migration'
import type { WalletBalance } from '@/entrypoints/background/stores/wallet'
import { walletStore } from '@/entrypoints/background/stores/wallet'
import { instanceStore } from '@/entrypoints/background/stores/instance'

/** The durable marker's storage key */
export const MIGRATION_COMPLETED_KEY = 'local:migration:completed'

class MigrationStore {
  /** The marker item, outside every wallet state save and load */
  private completedItem = storage.defineItem<boolean>(MIGRATION_COMPLETED_KEY, {
    init: () => false,
  })

  /**
   * The marker's storage item, watched by the content script so a strip
   * unlocks the moment the marker lands.
   * @returns {ReturnType<typeof storage.defineItem<boolean>>}
   */
  get completedStorageItem() {
    return this.completedItem
  }

  /**
   * Read the marker. A failed read answers false, which keeps the gate
   * armed rather than silently skipping it.
   * @returns {Promise<boolean>} Whether the migration is recorded complete
   */
  async getCompleted(): Promise<boolean> {
    try {
      return (await this.completedItem.getValue()) === true
    } catch (e) {
      console.error('getCompleted: failed to read the migration marker:', e)
      return false
    }
  }

  /**
   * Write the marker. Failures propagate so the migration screen can show
   * the failed state and leave the v1 data untouched.
   * @param completed - The new marker state
   * @returns {Promise<void>}
   */
  async setCompleted(completed = true): Promise<void> {
    await this.completedItem.setValue(completed)
  }

  /**
   * True when the stored state is a v1 wallet awaiting the gate: the
   * seed phrase is non-empty and the marker is absent.
   * @returns {Promise<boolean>} Whether the migration gate is pending
   */
  async needsMigration(): Promise<boolean> {
    const [hasSeedPhrase, completed] = await Promise.all([
      walletStore.hasSeedPhrase(),
      this.getCompleted(),
    ])
    return isV1MigrationPending(hasSeedPhrase, completed)
  }

  /**
   * Read the read-only values the migration screen summarizes from the
   * existing v1 storage keys: the address, the balance, and the
   * instance's registration flag. A failed read answers the safe empty
   * summary so the gate still renders.
   * @returns {Promise<MigrationSummary>} The summary the screen renders
   */
  async getSummary(): Promise<MigrationSummary> {
    try {
      const [address, balance, registered] = await Promise.all([
        storage.getItem<string>('local:wallet:address'),
        walletStore.balanceStorageItem.getValue(),
        instanceStore.getRegisterStatus(),
      ])
      const storedBalance = balance as WalletBalance | null
      return {
        address: address ?? '',
        totalBalance: storedBalance?.total ?? '0',
        registered: registered === true,
      }
    } catch (e) {
      console.error('getSummary: failed to read the v1 summary:', e)
      return { address: '', totalBalance: '0', registered: false }
    }
  }
}

const migrationStore = new MigrationStore()
export { migrationStore }
