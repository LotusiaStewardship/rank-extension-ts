/**
 * The websocket keep-alive supervisor of the rebuilt wallet (DEV-557)
 *
 * Pins the supervisor against a fake endpoint: a socket found CLOSED or
 * CLOSING is closed and reopened before the tick runs; an OPEN socket is
 * ticked without a reopen; a failed check is logged and never escapes
 * into the interval; stop() ends the polling.
 *
 * Reference: entrypoints/background/modules/wallet-lifecycle.ts
 */

import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  WS_PING_INTERVAL_MS,
  startWsPingSupervisor,
} from '@/entrypoints/background/modules/wallet-lifecycle'
import type { WsEndpoint } from 'chronik-client'

interface FakeWs {
  ws: WsEndpoint
  closeCalls: number
  reopenCalls: number
  readyState: number
  failConnected: boolean
}

/** A fake chronik websocket endpoint with a mutable ready state. */
function fakeWs(initial: Partial<FakeWs> = {}): FakeWs {
  const state: FakeWs = {
    ws: {} as WsEndpoint,
    closeCalls: 0,
    reopenCalls: 0,
    readyState: 1, // OPEN
    failConnected: false,
    ...initial,
  }
  const connected = state.failConnected
    ? // A getter, not a stored promise: a stored rejected promise would
      // sit unhandled until the first tick reads it
      () => Promise.reject(new Error('connection probe failed'))
    : () =>
        Promise.resolve({ target: { readyState: state.readyState } as never })
  state.ws = {
    get connected() {
      return connected()
    },
    close: () => {
      state.closeCalls++
    },
    waitForOpen: () => {
      state.reopenCalls++
      return Promise.resolve()
    },
  } as unknown as WsEndpoint
  return state
}

const READY_STATE_OPEN = 1
const READY_STATE_CLOSING = 2
const READY_STATE_CLOSED = 3

afterEach(() => {
  vi.useRealTimers()
})

describe('WS_PING_INTERVAL_MS', () => {
  it('keeps the v1 5-second keep-alive cadence', () => {
    expect(WS_PING_INTERVAL_MS).toBe(5_000)
  })
})

describe('startWsPingSupervisor', () => {
  it('ticks on every interval while the socket is open', async () => {
    vi.useFakeTimers()
    const fake = fakeWs({ readyState: READY_STATE_OPEN })
    const onTick = vi.fn()
    startWsPingSupervisor({ ws: fake.ws, onTick, intervalMs: 100 })
    await vi.advanceTimersByTimeAsync(250)
    expect(onTick).toHaveBeenCalledTimes(2)
    expect(onTick).toHaveBeenNthCalledWith(1, false)
    expect(onTick).toHaveBeenNthCalledWith(2, false)
    expect(fake.closeCalls).toBe(0)
    expect(fake.reopenCalls).toBe(0)
  })

  it('reopens a CLOSED socket before ticking', async () => {
    vi.useFakeTimers()
    const fake = fakeWs({ readyState: READY_STATE_CLOSED })
    const onTick = vi.fn()
    startWsPingSupervisor({ ws: fake.ws, onTick, intervalMs: 100 })
    await vi.advanceTimersByTimeAsync(150)
    expect(fake.closeCalls).toBe(1)
    expect(fake.reopenCalls).toBe(1)
    expect(onTick).toHaveBeenCalledTimes(1)
    expect(onTick).toHaveBeenCalledWith(true)
  })

  it('reopens a CLOSING socket too', async () => {
    vi.useFakeTimers()
    const fake = fakeWs({ readyState: READY_STATE_CLOSING })
    const onTick = vi.fn()
    startWsPingSupervisor({ ws: fake.ws, onTick, intervalMs: 100 })
    await vi.advanceTimersByTimeAsync(150)
    expect(fake.closeCalls).toBe(1)
    expect(fake.reopenCalls).toBe(1)
    expect(onTick).toHaveBeenCalledTimes(1)
    expect(onTick).toHaveBeenCalledWith(true)
  })

  it('ticks after a forced reopen (reconciliation is never skipped)', async () => {
    vi.useFakeTimers()
    const fake = fakeWs({ readyState: READY_STATE_CLOSED })
    const onTick = vi.fn()
    startWsPingSupervisor({ ws: fake.ws, onTick, intervalMs: 100 })
    await vi.advanceTimersByTimeAsync(100)
    expect(onTick).toHaveBeenCalledOnce()
    expect(onTick).toHaveBeenCalledWith(true)
  })

  it('a failing connection probe is logged, never thrown', async () => {
    // Real timers: the rejected probe promise must be awaited (and caught)
    // promptly, not left pending under fake time.
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const fake = fakeWs({ failConnected: true })
    const onTick = vi.fn()
    const supervisor = startWsPingSupervisor({
      ws: fake.ws,
      onTick,
      intervalMs: 20,
    })
    await new Promise(resolve => setTimeout(resolve, 60))
    supervisor.stop()
    expect(errorSpy).toHaveBeenCalled()
    expect(onTick).not.toHaveBeenCalled()
    errorSpy.mockRestore()
  })

  it('stop() ends the polling', async () => {
    vi.useFakeTimers()
    const fake = fakeWs()
    const onTick = vi.fn()
    const supervisor = startWsPingSupervisor({
      ws: fake.ws,
      onTick,
      intervalMs: 100,
    })
    await vi.advanceTimersByTimeAsync(100)
    expect(onTick).toHaveBeenCalledTimes(1)
    supervisor.stop()
    supervisor.stop() // idempotent
    await vi.advanceTimersByTimeAsync(500)
    expect(onTick).toHaveBeenCalledTimes(1)
  })
})
