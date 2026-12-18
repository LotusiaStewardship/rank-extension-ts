/**
 * Unit: voteLedgerStore, the own-vote ledger (DEV-629, DEV-660)
 *
 * The ledger records the user's own votes only, one entry per post: a first
 * cast appends, a re-cast on the same post replaces the entry in place with
 * the latest values. A txid already recorded appends nothing: one transaction
 * is one vote. The side panel reads the ledger whole, and the avatar badge
 * derives a profile's reveal from it.
 */

import { describe, it, expect } from 'vitest'
import type { VoteLedgerEntry } from '@/entrypoints/background/stores/vote-ledger'
import { avatarBadgeStateForProfile } from '@/utils/avatar-badge'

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
    const second = entry({ postId: 'post-2', txid: 'cc'.repeat(32) })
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

  it('merges a re-cast on the same post in place, taking the latest values', async () => {
    storedValues.clear()
    const first = entry({ direction: 'positive' })
    await voteLedgerStore.appendEntry(first)
    // A direction flip casts a new transaction: a new txid on the same post
    const reCast = entry({
      direction: 'negative',
      amountSats: 20_000_000,
      targetExcerpt: 'excerpt as shown when re-cast',
      timestamp: '2026-12-13T09:30:00.000Z',
      txid: 'bb'.repeat(32),
    })
    expect(await voteLedgerStore.appendEntry(reCast)).toBe(true)
    const recorded = await voteLedgerStore.getEntries()
    expect(recorded).toEqual([reCast])
    expect(recorded).toHaveLength(1)
  })

  it('replaces a same-direction re-cast with a different amount in place', async () => {
    storedValues.clear()
    const first = entry({ amountSats: 10_000_000 })
    await voteLedgerStore.appendEntry(first)
    const reCast = entry({
      amountSats: 50_000_000,
      timestamp: '2026-12-13T09:30:00.000Z',
      txid: 'bb'.repeat(32),
    })
    expect(await voteLedgerStore.appendEntry(reCast)).toBe(true)
    const recorded = await voteLedgerStore.getEntries()
    expect(recorded).toEqual([reCast])
    expect(recorded).toHaveLength(1)
  })

  it('treats a recorded txid as a no-op even when it names another post', async () => {
    storedValues.clear()
    const vote = entry()
    await voteLedgerStore.appendEntry(vote)
    const repeated = entry({
      postId: 'post-2',
      targetExcerpt: 'a different post',
      txid: vote.txid,
    })
    expect(await voteLedgerStore.appendEntry(repeated)).toBe(false)
    expect(await voteLedgerStore.getEntries()).toEqual([vote])
  })

  it('keeps exactly one entry per postId across appends and repeated re-casts', async () => {
    storedValues.clear()
    await voteLedgerStore.appendEntry(entry({ txid: 'aa'.repeat(32) }))
    await voteLedgerStore.appendEntry(
      entry({ postId: 'post-2', txid: 'bb'.repeat(32) }),
    )
    await voteLedgerStore.appendEntry(
      entry({
        direction: 'negative',
        amountSats: 20_000_000,
        timestamp: '2026-12-13T09:30:00.000Z',
        txid: 'cc'.repeat(32),
      }),
    )
    const latest = entry({
      direction: 'positive',
      amountSats: 30_000_000,
      timestamp: '2026-12-13T10:00:00.000Z',
      txid: 'dd'.repeat(32),
    })
    expect(await voteLedgerStore.appendEntry(latest)).toBe(true)
    const ledger = await voteLedgerStore.getEntries()
    expect(ledger).toEqual([
      latest,
      entry({ postId: 'post-2', txid: 'bb'.repeat(32) }),
    ])
    expect(ledger.map(recorded => recorded.postId)).toEqual([
      'post-1',
      'post-2',
    ])
    expect(new Set(ledger.map(recorded => recorded.postId)).size).toBe(
      ledger.length,
    )
  })

  it('keeps a merged entry in its cast position among other posts', async () => {
    storedValues.clear()
    await voteLedgerStore.appendEntry(entry({ txid: 'aa'.repeat(32) }))
    await voteLedgerStore.appendEntry(
      entry({ postId: 'post-2', profileId: 'briony', txid: 'bb'.repeat(32) }),
    )
    const reCast = entry({
      timestamp: '2026-12-13T10:00:00.000Z',
      txid: 'cc'.repeat(32),
    })
    await voteLedgerStore.appendEntry(reCast)
    expect(await voteLedgerStore.getEntries()).toEqual([
      reCast,
      entry({ postId: 'post-2', profileId: 'briony', txid: 'bb'.repeat(32) }),
    ])
  })

  it('appends a cast on a second post beside a recorded one', async () => {
    storedValues.clear()
    const first = entry()
    const second = entry({
      postId: 'post-2',
      txid: 'dd'.repeat(32),
      direction: 'negative',
    })
    await voteLedgerStore.appendEntry(first)
    expect(await voteLedgerStore.appendEntry(second)).toBe(true)
    expect(await voteLedgerStore.getEntries()).toEqual([first, second])
  })

  it('keeps every distinct profile revealed under a merged ledger', async () => {
    storedValues.clear()
    await voteLedgerStore.appendEntry(entry({ profileId: 'alice' }))
    await voteLedgerStore.appendEntry(
      entry({ postId: 'post-2', profileId: 'briony', txid: 'bb'.repeat(32) }),
    )
    // The re-cast replaces alice's entry, never removes it, so both
    // profiles keep the badge's revealed state
    await voteLedgerStore.appendEntry(
      entry({
        direction: 'negative',
        timestamp: '2026-12-13T11:00:00.000Z',
        txid: 'cc'.repeat(32),
      }),
    )
    const ledger = await voteLedgerStore.getEntries()
    expect(ledger).toHaveLength(2)
    expect(avatarBadgeStateForProfile(ledger, 'alice')).toBe('revealed')
    expect(avatarBadgeStateForProfile(ledger, 'briony')).toBe('revealed')
  })
})
