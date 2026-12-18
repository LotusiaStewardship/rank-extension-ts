/**
 * The glance's pure display and state helpers (DEV-632, DEV-766).
 *
 * The popup is a glance, not a workspace: the wallet card, the user's own
 * activity totals, the registration status, and the footer price, in one
 * scroll with no tabs (the Vote-to-Reveal ruling: own wallet, own totals,
 * own registration; no public ranks). The activity totals come from the
 * local own-vote ledger; the backend stats summary only supplies the
 * Member since date. Everything here is a pure function of its inputs so
 * the rendered states stay unit testable outside the browser; the
 * component that renders them lives in
 * `components/pages/popup/Glance.vue`.
 */
import type { VoteLedgerEntry } from '@/entrypoints/background/stores/vote-ledger'

/** One entry of the wallet summary array the RANK API stats endpoint answers with */
export type GlanceStats = {
  firstSeen: string
  lastSeen: string
  scriptPayload: string
  totalSats: string
  totalVotes: number
}

/**
 * The backend stats lifecycle: `loading` while the first request is in
 * flight, `ready` once the summary is on screen, and the two failure
 * shapes the fetch contract produces: `offline` (the network itself
 * failed) and `error` (the API answered but no usable summary came back).
 * It drives the Member since figure and the stats failure panel; the
 * local ledger totals stand regardless of this lifecycle.
 */
export type StatsStatus = 'loading' | 'ready' | 'offline' | 'error'

/**
 * Shorten an address for the wallet card, keeping the prefix, a head, an
 * ellipsis, and a tail (mockup: `lotus:qrx7k3…4wp2`). A copy action still
 * carries the full address; only the display is shortened.
 * @param address - The full wallet address
 * @param head - Leading characters to keep (defaults keep the `lotus_` prefix plus six)
 * @param tail - Trailing characters to keep
 * @returns The shortened display form, or the input when it is already short
 */
export const shortenAddress = (address: string, head = 12, tail = 4): string => {
  if (address.length <= head + tail + 1) {
    return address
  }
  return `${address.slice(0, head)}…${address.slice(-tail)}`
}

/**
 * Render satoshis as the XPI figure the glance shows: grouped with the
 * US locale, at the wallet's decimal precision
 * @param sats - The amount in satoshis
 * @returns The grouped XPI figure, e.g. `12,480`
 */
export const toXpiFigure = (sats: string | number): string =>
  (Number(sats) / 1_000_000).toLocaleString('en-US', {
    maximumFractionDigits: 6,
  })

/**
 * Format the `firstSeen` timestamp as the Member since date
 * @param firstSeen - The ISO timestamp the stats endpoint answers with
 * @returns `Dec 12, 2026` shape; `Not yet` while the wallet has no stats
 */
export const formatMemberSince = (firstSeen?: string): string => {
  if (!firstSeen) {
    return 'Not yet'
  }
  const date = new Date(firstSeen)
  if (Number.isNaN(date.getTime())) {
    return 'Not yet'
  }
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

/** The quiet placeholder the Member since figure carries while backend stats are unavailable */
export const MEMBER_SINCE_UNAVAILABLE = 'Unavailable'

/**
 * Summarize the local own-vote ledger: one vote per recorded entry, and the
 * sum of each entry's amount in satoshis as the burned total
 * @param entries - The local own-vote ledger entries
 * @returns The votes cast count and the burned total in satoshis
 */
export const summarizeLedger = (
  entries: Pick<VoteLedgerEntry, 'amountSats'>[],
): { votesCast: number; burnedSats: number } => ({
  votesCast: entries.length,
  burnedSats: entries.reduce((sum, entry) => sum + entry.amountSats, 0),
})

/**
 * Format the Member since figure: the firstSeen date once the backend
 * stats are ready, and a distinct quiet placeholder while the request is
 * unavailable, never a zero or "Not yet" that would read as a value
 * @param status - The backend stats lifecycle
 * @param firstSeen - The ISO timestamp the stats endpoint answers with
 * @returns The formatted date, `Not yet` for a ready summary with no date, or the quiet placeholder
 */
export const formatMemberSinceFigure = (
  status: StatsStatus,
  firstSeen?: string,
): string =>
  status === 'ready' ? formatMemberSince(firstSeen) : MEMBER_SINCE_UNAVAILABLE

/**
 * True while the wallet holds no Lotus at all: the footer then offers
 * Receive and Give in place of the Open workspace button
 * @param total - The total balance in satoshis
 * @returns Whether the balance is zero
 */
export const isWalletEmpty = (total: string): boolean =>
  !(Number(total) > 0)

/**
 * Build the authenticated stats summary URL
 * @param apiBase - The RANK API base, e.g. DEFAULT_RANK_API
 * @param instanceId - The mined instance id
 * @param scriptPayload - The wallet's 20-byte P2PKH script payload
 * @returns The wallet summary endpoint URL
 */
export const statsSummaryUrl = (
  apiBase: string,
  instanceId: string,
  scriptPayload: string,
): string => `${apiBase}/wallet/summary/${instanceId}/${scriptPayload}`
