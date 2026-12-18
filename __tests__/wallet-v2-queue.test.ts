/**
 * The rebuilt wallet's serialized event queue (DEV-557)
 *
 * Pins the drain contract: strict FIFO, one handler at a time (a handler
 * runs to full completion, awaits included, before the next starts),
 * error isolation (a throwing handler is logged and the queue continues),
 * the busy flag only while a drain owns the queue, and no lost events
 * (pushes that land while the drain is running are processed by it).
 *
 * Reference: entrypoints/background/modules/wallet-queue.ts
 */

import { describe, it, expect, vi } from 'vitest'
import {
  drainEventQueue,
  emptyWalletEventQueue,
  type WalletEventProcessor,
} from '@/entrypoints/background/modules/wallet-queue'
import { WalletManager } from '@/entrypoints/background/modules/wallet'

/** A deferred promise the test resolves explicitly. */
function deferred<T>(): { promise: Promise<T>; resolve: (v: T) => void } {
  let resolve!: (v: T) => void
  const promise = new Promise<T>(res => {
    resolve = res
  })
  return { promise, resolve }
}

describe('drainEventQueue', () => {
  it('runs queued handlers in FIFO order', async () => {
    const queue = emptyWalletEventQueue()
    const order: string[] = []
    queue.pending.push([
      async () => {
        order.push('first')
      },
      undefined,
    ])
    queue.pending.push([
      async () => {
        order.push('second')
      },
      undefined,
    ])
    await drainEventQueue(queue)
    expect(order).toEqual(['first', 'second'])
  })

  it('starts the next handler only after the previous one fully resolves', async () => {
    const queue = emptyWalletEventQueue()
    const gate = deferred<void>()
    const events: string[] = []
    queue.pending.push([
      async () => {
        events.push('slow-start')
        await gate.promise
        events.push('slow-end')
      },
      undefined,
    ])
    queue.pending.push([
      async () => {
        events.push('fast-start')
      },
      undefined,
    ])
    const drained = drainEventQueue(queue)
    await new Promise(resolve => setTimeout(resolve, 10))
    // The second handler must not have started while the first is awaiting
    expect(events).toEqual(['slow-start'])
    gate.resolve()
    await drained
    expect(events).toEqual(['slow-start', 'slow-end', 'fast-start'])
  })

  it('passes the queued data to its handler', async () => {
    const queue = emptyWalletEventQueue()
    const seen: unknown[] = []
    queue.pending.push([
      async data => {
        seen.push(data)
      },
      'a-txid',
    ])
    await drainEventQueue(queue)
    expect(seen).toEqual(['a-txid'])
  })

  it('isolates a throwing handler: logs it and keeps draining', async () => {
    const queue = emptyWalletEventQueue()
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const ran: boolean[] = []
    queue.pending.push([
      async () => {
        throw new Error('handler exploded')
      },
      undefined,
    ])
    queue.pending.push([
      async () => {
        ran.push(true)
      },
      undefined,
    ])
    await drainEventQueue(queue)
    expect(ran).toEqual([true])
    expect(errorSpy).toHaveBeenCalledOnce()
    errorSpy.mockRestore()
  })

  it('holds busy for the whole drain and clears it after', async () => {
    const queue = emptyWalletEventQueue()
    const gate = deferred<void>()
    const busyDuring: boolean[] = []
    queue.pending.push([
      async () => {
        busyDuring.push(queue.busy)
        await gate.promise
      },
      undefined,
    ])
    const drained = drainEventQueue(queue)
    expect(queue.busy).toBe(true)
    gate.resolve()
    await drained
    expect(busyDuring).toEqual([true])
    expect(queue.busy).toBe(false)
  })

  it('a second drain call while busy returns immediately without disturbing the first', async () => {
    const queue = emptyWalletEventQueue()
    const gate = deferred<void>()
    let ran = 0
    queue.pending.push([
      async () => {
        ran++
        await gate.promise
      },
      undefined,
    ])
    const first = drainEventQueue(queue)
    // The overlapping call sees busy and must not run anything
    await expect(drainEventQueue(queue)).resolves.toBeUndefined()
    expect(ran).toBe(1)
    gate.resolve()
    await first
    expect(ran).toBe(1)
  })

  it('processes events pushed while the drain is running (none lost)', async () => {
    const queue = emptyWalletEventQueue()
    const gate = deferred<void>()
    const processed: string[] = []
    queue.pending.push([
      async () => {
        // A websocket event arrives while the first handler is running
        queue.pending.push([
          async data => {
            processed.push(String(data))
          },
          'late-event',
        ])
        await gate.promise
      },
      undefined,
    ])
    const drained = drainEventQueue(queue)
    gate.resolve()
    await drained
    expect(processed).toEqual(['late-event'])
    expect(queue.pending.length).toBe(0)
    expect(queue.busy).toBe(false)
  })

  it('an empty queue drains without ever setting busy', async () => {
    const queue = emptyWalletEventQueue()
    await drainEventQueue(queue)
    expect(queue.busy).toBe(false)
    expect(queue.pending).toEqual([])
  })

  it('a rejected handler keeps the busy bookkeeping honest (finally)', async () => {
    const queue = emptyWalletEventQueue()
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    queue.pending.push([
      (async () => {
        throw new Error('boom')
      }) as unknown as WalletEventProcessor,
      undefined,
    ])
    await drainEventQueue(queue)
    expect(queue.busy).toBe(false)
    errorSpy.mockRestore()
  })
})

describe('WalletManager.enqueueOperation', () => {
  it('runs the operation through the serialized queue and resolves its answer', async () => {
    const wm = new WalletManager()
    const answer = await wm.enqueueOperation<string>(
      async data => `answered:${String(data)}`,
      'payload',
    )
    expect(answer).toBe('answered:payload')
    expect(wm.queue).toEqual({ busy: false, pending: [] })
  })

  it('serializes a popup operation behind an in-flight event and preserves order', async () => {
    const wm = new WalletManager()
    const gate = deferred<void>()
    const order: string[] = []
    const first = wm.enqueueOperation<void>(async () => {
      order.push('first-start')
      await gate.promise
      order.push('first-end')
    }, undefined)
    const second = wm.enqueueOperation<string>(async () => {
      order.push('second')
      return 'second-answer'
    }, undefined)
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(order).toEqual(['first-start'])
    gate.resolve()
    await first
    await expect(second).resolves.toBe('second-answer')
    expect(order).toEqual(['first-start', 'first-end', 'second'])
  })

  it('rejects the caller with the handler error while keeping the queue usable', async () => {
    const wm = new WalletManager()
    const failed = wm.enqueueOperation<string>(async () => {
      throw new Error('broadcast refused')
    }, undefined)
    await expect(failed).rejects.toThrow('broadcast refused')
    expect(wm.queue.busy).toBe(false)
    const next = wm.enqueueOperation<string>(async () => 'next-answer', undefined)
    await expect(next).resolves.toBe('next-answer')
  })
})
