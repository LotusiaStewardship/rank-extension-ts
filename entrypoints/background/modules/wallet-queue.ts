/**
 * The wallet's serialized event queue (DEV-557)
 *
 * Every websocket event, popup-driven operation, and periodic
 * reconciliation enters one FIFO queue. A queued handler runs to full
 * completion, including all of its awaits, before the next handler
 * starts, so two handlers can never interleave mutations of the UTXO
 * cache or the balance.
 *
 * The drain is re-entrancy safe: a second call while a drain is running
 * returns immediately, and the running loop picks up everything pushed
 * while it was working, because the pending list is re-checked after
 * every handler. A handler that throws is logged and the queue keeps
 * going; one bad event cannot stall the wallet.
 *
 * Reference: entrypoints/background/modules/wallet.ts (the manager that
 * owns the queue and its handlers)
 */

/**
 * Data a queued handler receives. The union mirrors the wallet messaging
 * payloads the manager accepts (send parameters, RANK vote parameters,
 * websocket txids and block hashes, or nothing).
 */
export type WalletEventData =
  | string
  // Send parameters: `popup:sendLotus`
  | { outAddress: string; outValue: number }
  // RANK vote parameters: `content-script:submitRankVote`
  | {
      ranks: Array<{
        sentiment: string
        platform: string
        profileId: string
        postId?: string
      }>
      voteAmountSats: string
    }
  | undefined

/** A queued `EventProcessor` that runs against its queued event data. */
export type WalletEventProcessor = (
  data: WalletEventData,
) => Promise<void | string | string[] | null>

/** A handler paired with its data, waiting in the queue. */
export type PendingWalletEvent = [WalletEventProcessor, WalletEventData]

/** Runtime queue holding pending events until the drain executes them. */
export type WalletEventQueue = {
  /** True while a drain owns the queue. */
  busy: boolean
  /** Events waiting to run, in arrival order. */
  pending: PendingWalletEvent[]
}

export const emptyWalletEventQueue = (): WalletEventQueue => ({
  busy: false,
  pending: [],
})

/**
 * Drain the queue until it is empty.
 *
 * Sets `busy` only while this call owns the drain. Handlers run strictly
 * one at a time in FIFO order; a handler that throws is logged and the
 * drain continues with the next event. Events pushed while the drain is
 * running are processed by the same drain before it finishes.
 */
export const drainEventQueue = async (
  queue: WalletEventQueue,
): Promise<void> => {
  // A running drain re-checks `pending` after every handler, so it will
  // pick up anything queued in the meantime.
  if (queue.busy) {
    return
  }
  queue.busy = true
  try {
    while (queue.pending.length > 0) {
      const event = queue.pending.shift()
      if (!event) {
        continue
      }
      const [processor, data] = event
      try {
        await processor(data)
      } catch (e) {
        console.error(e)
      }
    }
  } finally {
    queue.busy = false
  }
}
