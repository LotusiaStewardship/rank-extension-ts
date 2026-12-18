/**
 * Unit: the glance's pure display and state helpers (DEV-632, DEV-766).
 *
 * entrypoints/popup/glance.ts carries the rendered decisions of the
 * popup glance: the shortened address form, the grouped XPI figures, the
 * Member since date with its `Not yet` fallback and its quiet
 * unavailable state, the local ledger totals, the empty-wallet test that
 * swaps the footer's primary action, and the stats endpoint URL. The
 * date formatting is compared against the same `Intl` call the helper
 * makes so the pin holds in every timezone.
 */

import { describe, it, expect } from 'vitest'
import {
  shortenAddress,
  toXpiFigure,
  formatMemberSince,
  formatMemberSinceFigure,
  MEMBER_SINCE_UNAVAILABLE,
  summarizeLedger,
  isWalletEmpty,
  statsSummaryUrl,
} from '@/entrypoints/popup/glance'

describe('shortenAddress', () => {
  // The characterization address from the BIP44 vectors.
  const ADDRESS = 'lotus_16PSJQrF8xbn6NmvRVM9sD12HvsyuQjLQNkQN6UG1'

  it('keeps the prefix, a head, an ellipsis, and a tail', () => {
    // The mockup's display form: prefix plus six, ellipsis, four.
    expect(shortenAddress(ADDRESS)).toBe('lotus_16PSJQ…6UG1')
  })

  it('returns a short address unchanged', () => {
    expect(shortenAddress('lotus_16PSJQ6UG1')).toBe('lotus_16PSJQ6UG1')
  })

  it('honors custom head and tail lengths', () => {
    expect(shortenAddress(ADDRESS, 8, 6)).toBe('lotus_16…QN6UG1')
  })
})

describe('toXpiFigure', () => {
  it('renders whole XPI grouped with the US locale', () => {
    expect(toXpiFigure('12480000000')).toBe('12,480')
    expect(toXpiFigure('0')).toBe('0')
  })

  it('keeps the wallet decimal precision', () => {
    expect(toXpiFigure('1248005000')).toBe('1,248.005')
    expect(toXpiFigure('1248000500')).toBe('1,248.0005')
  })
})

describe('formatMemberSince', () => {
  it('formats the first seen timestamp as a short US date', () => {
    const instant = '2026-12-12T12:00:00Z'
    // Echo the helper's own Intl call so the pin is timezone-proof.
    expect(formatMemberSince(instant)).toBe(
      new Date(instant).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      }),
    )
    expect(formatMemberSince(instant)).toMatch(/^\w{3} \d{1,2}, \d{4}$/)
  })

  it('answers Not yet while the wallet has no first seen date', () => {
    expect(formatMemberSince(undefined)).toBe('Not yet')
    expect(formatMemberSince('')).toBe('Not yet')
  })

  it('answers Not yet for an unparseable date', () => {
    expect(formatMemberSince('not-a-date')).toBe('Not yet')
  })
})

describe('formatMemberSinceFigure', () => {
  it('renders the date once the backend stats are ready', () => {
    const instant = '2026-12-12T12:00:00Z'
    expect(formatMemberSinceFigure('ready', instant)).toBe(
      formatMemberSince(instant),
    )
  })

  it('renders Not yet for a ready summary with no usable date', () => {
    expect(formatMemberSinceFigure('ready', undefined)).toBe('Not yet')
    expect(formatMemberSinceFigure('ready', '')).toBe('Not yet')
  })

  it('renders the quiet placeholder while backend stats are unavailable', () => {
    for (const status of ['loading', 'offline', 'error'] as const) {
      const figure = formatMemberSinceFigure(status, '2026-12-12T12:00:00Z')
      expect(figure).toBe(MEMBER_SINCE_UNAVAILABLE)
      expect(figure).not.toBe('0')
      expect(figure).not.toBe('Not yet')
    }
  })
})

describe('summarizeLedger', () => {
  it('counts one vote per entry and sums the amounts in satoshis', () => {
    expect(
      summarizeLedger([
        { amountSats: 100_000_000 },
        { amountSats: 200_000_000 },
      ]),
    ).toEqual({ votesCast: 2, burnedSats: 300_000_000 })
  })

  it('is zero and zero for an empty ledger', () => {
    expect(summarizeLedger([])).toEqual({ votesCast: 0, burnedSats: 0 })
  })
})

describe('isWalletEmpty', () => {
  it('is true at zero satoshis', () => {
    expect(isWalletEmpty('0')).toBe(true)
  })

  it('is true when the balance is not a number', () => {
    expect(isWalletEmpty('')).toBe(true)
  })

  it('is false once the wallet holds any satoshi', () => {
    expect(isWalletEmpty('1')).toBe(false)
    expect(isWalletEmpty('12480000000')).toBe(false)
  })
})

describe('statsSummaryUrl', () => {
  it('builds the wallet summary endpoint from the API base', () => {
    expect(
      statsSummaryUrl('https://rank.example.test/api/v1', 'ab'.repeat(32), 'cd'.repeat(20)),
    ).toBe(
      `https://rank.example.test/api/v1/wallet/summary/${'ab'.repeat(32)}/${'cd'.repeat(20)}`,
    )
  })
})
