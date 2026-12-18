/**
 * Chronik websocket keep-alive supervisor (DEV-557)
 *
 * The background service worker's websocket can sit in CLOSED or CLOSING
 * while the client's own auto-reconnect stalls, and a service worker that
 * has nothing else to do can be suspended entirely. The supervisor polls
 * the endpoint's connection state on a fixed interval: a dying socket is
 * closed and reopened (the chronik client resubscribes every stored
 * subscription on reconnect), and every tick hands control to the caller
 * once the socket is alive again, so the wallet can enqueue a
 * reconciliation through its serialized event queue.
 *
 * Unlike the v1 interval this replaces, a tick is never dropped while a
 * queue drain is in flight: the caller's queue serializes the work, so
 * enqueueing is always safe.
 *
 * Reference: chronik-client WsEndpoint (connected, close, waitForOpen)
 */

import type { WsEndpoint } from 'chronik-client'

/** How often the supervisor checks the socket and ticks the wallet. */
export const WS_PING_INTERVAL_MS = 5_000

/** WebSocket readyState: the socket is closing. */
const WS_READY_STATE_CLOSING = 2
/** WebSocket readyState: the socket is closed. */
const WS_READY_STATE_CLOSED = 3

export interface WsPingSupervisor {
  /** Stop polling. Safe to call more than once. */
  stop(): void
}

/**
 * Poll the websocket endpoint and keep it alive.
 *
 * @param params.ws The chronik websocket endpoint to supervise
 * @param params.intervalMs Poll interval; defaults to
 *   {@link WS_PING_INTERVAL_MS}
 * @param params.onTick Called after every successful check with whether
 *   this tick reopened a dead socket; the manager uses it to enqueue a
 *   chain-state resync after a reopen and a UTXO reconciliation every tick
 */
export const startWsPingSupervisor = (params: {
  ws: WsEndpoint
  intervalMs?: number
  onTick: (reopened: boolean) => void | Promise<void>
}): WsPingSupervisor => {
  const intervalMs = params.intervalMs ?? WS_PING_INTERVAL_MS
  const timer = setInterval(() => {
    void superviseOnce(params.ws, params.onTick)
  }, intervalMs)
  return {
    stop: () => clearInterval(timer),
  }
}

/** One supervisor tick: reopen a dying socket, then tick the caller. */
const superviseOnce = async (
  ws: WsEndpoint,
  onTick: (reopened: boolean) => void | Promise<void>,
): Promise<void> => {
  try {
    let reopened = false
    const connected = await ws.connected
    const target = connected?.target
    if (
      target &&
      (target.readyState === WS_READY_STATE_CLOSED ||
        target.readyState === WS_READY_STATE_CLOSING)
    ) {
      // The endpoint's auto-reconnect has stalled: force a close and
      // reopen. Reopening resubscribes every stored subscription.
      ws.close()
      await ws.waitForOpen()
      reopened = true
      console.warn(
        `chronik websocket reconnected after state "${target.readyState}"`,
      )
    }
    await onTick(reopened)
  } catch (e) {
    // A failed check (reopen refused, endpoint already ending) must never
    // escape into the interval; the next tick retries.
    console.error('chronik websocket ping supervisor', e)
  }
}
