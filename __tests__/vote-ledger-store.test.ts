/**
 * Unit: voteLedgerStore, the own-vote ledger (DEV-629)
 *
 * The ledger records the user's own votes only, one entry per successful
 * cast, deduped by txid: a txid already recorded appends nothing. The side
 * panel reads the ledger whole.
 */

import { describe, it, expect } from 'vitest'
import type { VoteLedgerEntry } from '@/entrypoints/background/stores/vote-ledger'

// An in-memory stand-in for WXT storage, installed before the store module
// loads: its module body destructures the auto-imported `storage` global at
// load time, so the stand-in must already be in place.
const storedValues = new Map<string, unknown>()
;(globalThis as unknown as Record<string, unknown>).storage = {
  defineItem: (key: string, options?: { init?: () => unknown }) => ({
    getValue: async () =>
      storedValues.has(key) ? storedValues.get(key) : options?.init?.(),
    setValue: async (value: unknown) => {
      storedValues.set(key, value)
    },
  }),
  getItem: async () => undefined,
  setItem: async () => undefined,
  getItems: async (items: Array<{ key: string }>) =>
    items.map(item => ({ key: item.key, value: undefined })),
  setItems: async () => undefined,
}

const { voteLedgerStore } = await import(
  '@/entrypoints/background/stores/vote-ledger'
)

/** One own vote, with every ledger field the panel reads */
const entry = (overrides: Partial<VoteLedgerEntry> = {}): VoteLedgerEntry => ({
  postId: 'post-1',
  profileId: 'alice',
  direction: 'positive',
  amountSats: 10_000_000,
  targetExcerpt: 'first words of the post',
  timestamp: '2026-12-13T00:00:00.000Z',
  txid: 'aa'.repeat(32),
  ...overrides,
})

describe('voteLedgerStore', () => {
  it('starts empty', async () => {
    expect(await voteLedgerStore.getEntries()).toEqual([])
  })

  it('appends a successful vote and reads it back whole', async () => {
    const vote = entry()
    expect(await voteLedgerStore.appendEntry(vote)).toBe(true)
    expect(await voteLedgerStore.getEntries()).toEqual([vote])
  })

  it('keeps cast order, oldest first', async () => {
    storedValues.clear()
    const first = entry({ txid: 'bb'.repeat(32) })
    const second = entry({ txid: 'cc'.repeat(32) })
    await voteLedgerStore.appendEntry(first)
    await voteLedgerStore.appendEntry(second)
    expect(await voteLedgerStore.getEntries()).toEqual([first, second])
  })

  it('dedupes by txid: a recorded vote appends nothing', async () => {
    storedValues.clear()
    const vote = entry()
    await voteLedgerStore.appendEntry(vote)
    const repeat = entry({ targetExcerpt: 'different body, same txid' })
    expect(await voteLedgerStore.appendEntry(repeat)).toBe(false)
    const recorded = await voteLedgerStore.getEntries()
    expect(recorded).toEqual([vote])
    expect(recorded).toHaveLength(1)
  })

  it('appends a different txid beside a recorded one', async () => {
    storedValues.clear()
    const first = entry()
    const second = entry({ txid: 'dd'.repeat(32), direction: 'negative' })
    await voteLedgerStore.appendEntry(first)
    expect(await voteLedgerStore.appendEntry(second)).toBe(true)
    expect(await voteLedgerStore.getEntries()).toEqual([first, second])
  })
})
