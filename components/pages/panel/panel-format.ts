/**
 * Formatting for the side panel's figures, dates, and addresses (DEV-631).
 *
 * Pure string work, extracted so the pages stay template-thin and the
 * formats stay unit testable: the ledger rows, the stat tiles, and the
 * shell's account context all read through these.
 */
import { toLotusUnits } from '@/utils/functions'

/**
 * Format a satoshi amount as XPI in the US grouping the design shows
 * ("12480000000" becomes "12,480"; fractions keep their digits).
 * @param sats - The amount in satoshis
 * @returns {string} The grouped XPI figure
 */
export function formatXPI(sats: string | number): string {
  return toLotusUnits(sats).toLocaleString('en-US', {
    maximumFractionDigits: 6,
  })
}

/**
 * Leading characters kept when shortening an address: the `lotus_` prefix
 * plus four body characters.
 */
const ADDRESS_HEAD = 10
/** Trailing characters kept after the middle ellipsis */
const ADDRESS_TAIL = 4

/**
 * Shorten a Lotus address for the account context: the middle ellipsis keeps
 * the `lotus_` prefix plus four body characters and four trailing characters
 * ("lotus_16PSJQrF8xbn6NmvRVM9sD12HvsyuQjLQNkQN6UG1" becomes
 * "lotus_16PS…6UG1").
 * @param address - The full address
 * @returns {string} The shortened address, or the input when it is too short to shorten
 */
export function shortAddress(address: string): string {
  if (address.length <= ADDRESS_HEAD + ADDRESS_TAIL + 1) {
    return address
  }
  return `${address.slice(0, ADDRESS_HEAD)}\u2026${address.slice(-ADDRESS_TAIL)}`
}

/**
 * Format an ISO timestamp as the short date the ledger rows carry.
 * @param iso - The ISO 8601 timestamp
 * @returns {string} "Dec 12" style, or an empty string when the timestamp is unusable
 */
export function formatDateShort(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return ''
  }
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

/**
 * Format an ISO timestamp as the short date and vote time the ledger rows
 * carry, so two posts from the same day read apart at a glance: "Dec 12,
 * 2:41 PM".
 * @param iso - The ISO 8601 timestamp
 * @returns {string} "Dec 12, 2:41 PM" style, or an empty string when the timestamp is unusable
 */
export function formatDateShortWithTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return ''
  }
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

/**
 * Format an ISO timestamp as the long date the Member since tile carries.
 * @param iso - The ISO 8601 timestamp
 * @returns {string} "Dec 12, 2026" style, or an empty string when the timestamp is unusable
 */
export function formatDateLong(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return ''
  }
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

/**
 * The revealed aggregate's positive share, rounded to whole percent.
 * @param votesPositive - The target's Endorse count
 * @param votesNegative - The target's Flag count
 * @returns {number} The positive share from 0 to 100
 */
export function percentPositive(
  votesPositive: number,
  votesNegative: number,
): number {
  const total = votesPositive + votesNegative
  if (total <= 0) {
    return 0
  }
  return Math.round((votesPositive / total) * 100)
}

/**
 * The ledger row's revealed aggregate line, in the design's shape with
 * the strip's referent: "Revealed sentiment on this post: 89% positive
 * \u00b7 24 Endorse, 3 Flag". A target with no revealed votes says so
 * instead of showing a fabricated "0% positive".
 * @param votesPositive - The target's Endorse count
 * @param votesNegative - The target's Flag count
 * @returns {string} The one-line aggregate for the row
 */
export function aggregateLine(
  votesPositive: number,
  votesNegative: number,
): string {
  if (votesPositive === 0 && votesNegative === 0) {
    return 'No revealed sentiment on this post yet.'
  }
  return `Revealed sentiment on this post: ${percentPositive(votesPositive, votesNegative)}% positive \u00b7 ${votesPositive.toLocaleString('en-US')} Endorse, ${votesNegative.toLocaleString('en-US')} Flag`
}
