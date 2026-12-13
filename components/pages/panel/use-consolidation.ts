/**
 * The consolidation affordance the Overview's wallet health block and the
 * Wallet page's consolidation card share (DEV-631).
 *
 * Consolidation stays user-invoked (the DEV-559 decision); the composable
 * wraps the one background conversation both pages make, so the button's
 * busy state and result line cannot drift between them.
 */
import { shallowRef } from 'vue'
import { walletMessaging } from '@/entrypoints/background/messaging'

/** The consolidation affordance's state and action. */
export function useConsolidation() {
  /** True while the consolidation transaction is in flight. */
  const consolidating = shallowRef(false)
  /** The consolidation's txids, empty until one runs. */
  const consolidateTxids = shallowRef<string[]>([])
  /** The one result line under the button; empty when there is nothing to say. */
  const resultMessage = shallowRef('')

  /**
   * Consolidate the wallet's low-value outputs.
   * @returns {Promise<void>} Resolves when the background answers
   */
  async function consolidate(): Promise<void> {
    consolidating.value = true
    resultMessage.value = ''
    try {
      const txids = await walletMessaging.sendMessage(
        'popup:defragWallet',
        undefined,
      )
      consolidateTxids.value = txids
      resultMessage.value =
        txids.length === 0 ? 'No low-value outputs needed consolidating.' : ''
    } catch (e) {
      console.error('consolidate: the background refused the defrag:', e)
      resultMessage.value = 'Consolidation failed; try again.'
    }
    consolidating.value = false
  }

  return { consolidating, consolidateTxids, resultMessage, consolidate }
}
