/**
 * The consolidation affordance the Overview's wallet health block, the
 * Wallet page's consolidation card, and the Settings page's Consolidate
 * wallet section share (DEV-631).
 *
 * Consolidation stays user-invoked (the DEV-559 decision); the composable
 * wraps the one background conversation every surface makes, so the
 * button's busy state and result line cannot drift between them.
 *
 * A failed run is never the empty success line (DEV-658): the background
 * answers the `DefragFailure` shape for a real failure, and the composable
 * reduces its raw reason through `friendlyNodeReason` (DEV-646) while
 * keeping the raw text for the pages' Details disclosure.
 */
import { shallowRef } from 'vue'
import { walletMessaging } from '@/entrypoints/background/messaging'
import { friendlyNodeReason } from '@/utils/error-codes'

/** The consolidation affordance's state and action. */
export function useConsolidation() {
  /** True while the consolidation transaction is in flight. */
  const consolidating = shallowRef(false)
  /** The consolidation's txids, empty until one runs. */
  const consolidateTxids = shallowRef<string[]>([])
  /** The one result line under the button; empty when there is nothing to say. */
  const resultMessage = shallowRef('')
  /** The failed run's raw reason, empty unless the last run failed (DEV-658). */
  const consolidationError = shallowRef('')

  /**
   * Consolidate the wallet's low-value outputs.
   * @returns {Promise<void>} Resolves when the background answers
   */
  async function consolidate(): Promise<void> {
    consolidating.value = true
    resultMessage.value = ''
    consolidationError.value = ''
    try {
      const answer = await walletMessaging.sendMessage(
        'popup:defragWallet',
        undefined,
      )
      if (Array.isArray(answer)) {
        consolidateTxids.value = answer
        resultMessage.value =
          answer.length === 0 ? 'No low-value outputs needed consolidating.' : ''
      } else {
        // The background answered a real failure: keep the raw reason for
        // the Details disclosure and render the friendly line.
        consolidationError.value = answer.reason
        resultMessage.value = friendlyNodeReason(answer.reason)
      }
    } catch (e) {
      console.error('consolidate: the background refused the defrag:', e)
      // No answer arrived at all (no runtime, no listener): the same
      // render path, with the transport text as the raw reason.
      consolidationError.value = e instanceof Error ? e.message : String(e)
      resultMessage.value = friendlyNodeReason(consolidationError.value)
    }
    consolidating.value = false
  }

  return {
    consolidating,
    consolidateTxids,
    resultMessage,
    consolidationError,
    consolidate,
  }
}
