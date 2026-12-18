/**
 * Copyright 2025 The Lotusia Stewardship
 * Github: https://github.com/LotusiaStewardship
 * License: MIT
 */

/**
 * The rank strip's state model (DEV-633), pure and unit testable.
 *
 * `stripStateFromInputs` is the one mapping from everything the content
 * script knows about a post (the surface mode, wallet readiness, spendable
 * balance, the persisted vote, a cast in flight, the last cast failure, and
 * the cached post tally) to the state the strip renders. `RankStrip.vue`
 * renders whatever this returns and computes nothing else, so every state
 * the card names (rest, cast, revealed, locked, failure, insufficient,
 * guest, blurred, hidden) is decided here, where the tests can pin it.
 *
 * The reveal rule is Vote-to-Reveal: before the user's own vote on a post
 * there are no counts, no signal, and no public ranks. After it, the
 * revealed signal shows and stays: a re-cast or a failure preserves a prior
 * reveal, so only a first vote is blind.
 */
import type { RankTier, VoteDirection, VoteState } from '@lotusia/ui'
import type { PostMeta } from '@/entrypoints/background/stores'
import type { VoteLedgerEntry } from '@/entrypoints/background/stores/vote-ledger'
import { toMinifiedPercent } from '@/utils/functions'
import { Selector } from './dom'

/** Which DOM family the page speaks; mirrors the content entrypoint */
export type SurfaceMode = 'app' | 'guest'

/** The post's revealed tally: per-direction counts and the positive share */
export type StripCounts = {
  /** Positive votes on the post */
  endorse: number
  /** Negative votes on the post */
  flag: number
  /** Positive share of the sats weight, 0 to 100 */
  ratio: number
}

/** The user's reveal on a post: the direction they cast, and the tally once cached */
export type StripReveal = {
  direction: VoteDirection
  /** The cached tally, or null before the post's ranking data lands */
  counts: StripCounts | null
}

/** Why a cast failed; the node's own words travel under Details */
export type StripFailure = {
  direction: VoteDirection
  reason: string
}

/** Every state the rank strip renders */
export type StripState =
  /** The logged-out surface: read-only, no control, only the guest cue */
  | { kind: 'guest' }
  /** The extension has no initialized wallet */
  | { kind: 'no-wallet' }
  /** The wallet cannot cover the vote amount */
  | { kind: 'insufficient' }
  /** Resting, unvoted: the live control and the blind signal */
  | { kind: 'rest' }
  /** A cast is in flight; a prior reveal is preserved, a first vote stays blind */
  | { kind: 'casting'; reveal: StripReveal | null }
  /** The user's vote on this post, with the tally when it is cached */
  | { kind: 'revealed'; reveal: StripReveal }
  /** The last cast failed; the notice carries the ruled headline and the reason */
  | { kind: 'failure'; failure: StripFailure; reveal: StripReveal | null }

/** Everything the state mapping reads; snapshot values, no side effects */
export type StripInputs = {
  mode: SurfaceMode
  /** True when the content script holds a wallet script payload */
  walletReady: boolean
  /** True once the v1-to-v2 migration marker has landed */
  migrationCompleted: boolean
  /** The wallet's spendable balance, in satoshis */
  spendableSats: string
  /** The configured vote amount, in satoshis */
  voteAmountSats: string
  /** The user's persisted vote on the post, or null before a first vote */
  voted: VoteDirection | null
  /** A cast is in flight for this post */
  casting: boolean
  /** The last cast failed, with its direction and the node's reason */
  failure: StripFailure | null
  /** The cached post tally, or null before the post's ranking lands */
  counts: StripCounts | null
}

/**
 * Map the inputs to the strip's rendered state. Precedence: the guest
 * surface is read-only above all; a cast in flight is shown above a prior
 * failure; a failure is shown above the wallet states (a failure implies a
 * cast was attempted, which implies the wallet was ready); the wallet and
 * migration gates follow (no vote actions until the wallet is initialized
 * and the marker has landed); the balance gate follows; a persisted vote
 * always renders revealed.
 * @param inputs The snapshot to map
 * @returns The state the strip renders
 */
export function stripStateFromInputs(inputs: StripInputs): StripState {
  if (inputs.mode === 'guest') {
    return { kind: 'guest' }
  }
  if (inputs.casting) {
    return { kind: 'casting', reveal: revealFromInputs(inputs) }
  }
  if (inputs.failure) {
    return {
      kind: 'failure',
      failure: inputs.failure,
      reveal: revealFromInputs(inputs),
    }
  }
  if (!inputs.walletReady || !inputs.migrationCompleted) {
    return { kind: 'no-wallet' }
  }
  if (isBalanceInsufficient(inputs.spendableSats, inputs.voteAmountSats)) {
    return { kind: 'insufficient' }
  }
  if (inputs.voted) {
    return {
      kind: 'revealed',
      reveal: { direction: inputs.voted, counts: inputs.counts },
    }
  }
  return { kind: 'rest' }
}

/**
 * The preserved reveal for a cast-in-flight or failure state: the prior
 * vote with its tally, or null when this is a first vote (only a first
 * vote is blind).
 * @param inputs The snapshot to read
 */
function revealFromInputs(inputs: StripInputs): StripReveal | null {
  if (!inputs.voted) {
    return null
  }
  return { direction: inputs.voted, counts: inputs.counts }
}

/**
 * True when the spendable balance cannot cover the vote amount. An
 * unparseable balance counts as insufficient: the wallet cannot be trusted
 * to cover what it cannot report.
 * @param spendableSats The spendable balance, in satoshis
 * @param voteAmountSats The configured vote amount, in satoshis
 */
function isBalanceInsufficient(
  spendableSats: string,
  voteAmountSats: string,
): boolean {
  try {
    return BigInt(spendableSats) < BigInt(voteAmountSats)
  } catch {
    return true
  }
}

/**
 * Map the strip state to the vote control's state: live when the strip
 * invites a vote, voted when a reveal is preserved, locked in every state
 * that cannot accept one (guest renders no control at all and never
 * reaches the control, so it falls into locked).
 * @param state The strip state to map
 */
export function controlStateFromStrip(state: StripState): VoteState {
  const revealedDirection = revealedDirectionFromStrip(state)
  if (revealedDirection) {
    return revealedDirection === 'endorse' ? 'voted-endorse' : 'voted-flag'
  }
  if (state.kind === 'rest' || state.kind === 'failure') {
    return 'live'
  }
  return 'locked'
}

/**
 * The preserved vote direction the control should show as pressed, or null
 * when no reveal is preserved (rest, or a failure of a first vote).
 * @param state The strip state to read
 */
function revealedDirectionFromStrip(
  state: StripState,
): VoteDirection | null {
  if (state.kind === 'revealed') {
    return state.reveal.direction
  }
  if (
    (state.kind === 'casting' || state.kind === 'failure') &&
    state.reveal
  ) {
    return state.reveal.direction
  }
  return null
}

/**
 * The control's accessible name for the strip state, in the surface's
 * words (the approved frame labels).
 * @param state The strip state to name
 */
export function controlLabelFromStrip(state: StripState): string {
  switch (state.kind) {
    case 'casting':
      return 'Voting in progress'
    case 'no-wallet':
    case 'insufficient':
    case 'guest':
      return 'Voting is unavailable'
    case 'revealed':
      return 'Your vote on this post'
    case 'failure':
      return state.reveal ? 'Your vote on this post' : 'Vote on this post'
    case 'rest':
      return 'Vote on this post'
  }
}

/**
 * Why the control is locked, for the halves' tooltip; undefined when the
 * control is not locked.
 * @param state The strip state to read
 */
export function lockedReasonFromStrip(state: StripState): string | undefined {
  switch (state.kind) {
    case 'casting':
      return 'Casting vote'
    case 'no-wallet':
      return 'Set up the wallet to vote'
    case 'insufficient':
      return 'Insufficient balance'
    default:
      return undefined
  }
}

/**
 * The sentiment tier for a positive share, on the design model's canonical
 * bands: 90 to 100 percent positive reads green, 0 to 49 percent reads
 * red, and the four stops between carry the magnitude.
 * @param ratio The positive share, 0 to 100
 */
export function rankTierFromRatio(ratio: number): RankTier {
  if (ratio >= 90) return 'green'
  if (ratio >= 80) return 'lime'
  if (ratio >= 70) return 'yellow'
  if (ratio >= 60) return 'amber'
  if (ratio >= 50) return 'orange'
  return 'red'
}

/**
 * The tier for a post tally: undefined while the post carries no votes at
 * all, because no votes produced no sentiment and a tierless reveal falls
 * back to the blind ink (the design model's own neutral rendering).
 * @param counts The tally to tier
 */
export function rankTierForCounts(counts: StripCounts): RankTier | undefined {
  if (counts.endorse + counts.flag <= 0) {
    return undefined
  }
  return rankTierFromRatio(counts.ratio)
}

/**
 * Build the strip tally from one post ranking payload: the per-direction
 * counts, and the positive share from the sats weight.
 * @param data The post ranking payload from the RANK API
 */
export function countsFromRanking(data: {
  votesPositive: number
  votesNegative: number
  satsPositive: string
  satsNegative: string
}): StripCounts {
  return {
    endorse: data.votesPositive,
    flag: data.votesNegative,
    ratio: toMinifiedPercent(data.satsPositive, data.satsNegative),
  }
}

/**
 * Read X's rendered theme from the page's body background color. X renders
 * light (white), dim (near-black slate), and lights out (black); dim and
 * lights out both take the dark token set. The theme is read from what X
 * actually renders, never from `prefers-color-scheme`, so the strip follows
 * X's own display setting rather than the operating system's. An
 * unparseable value falls back to light, the token contract's default.
 * @param backgroundColor The computed background color of the page body
 * @returns The theme class the strip's shadow host must carry
 */
export function xThemeFromBackgroundColor(
  backgroundColor: string | null | undefined,
): 'light' | 'dark' {
  const channels = parseRgbChannels(backgroundColor)
  if (!channels) {
    return 'light'
  }
  const [red, green, blue] = channels
  const brightness = 0.299 * red + 0.587 * green + 0.114 * blue
  return brightness >= 128 ? 'light' : 'dark'
}

/**
 * Land one island shadow host's theme classes for the given X theme: the
 * token contract's dark palette arrives on `:host(.dark)`, and the `.light`
 * class holds the light palette against the operating system's
 * `prefers-color-scheme` (ADR-009's three contexts). Both classes together
 * keep every island, strip and blur overlay alike, on X's own rendering,
 * whatever the OS says.
 * @param host The island's shadow host element
 * @param theme The X theme the host must pair to
 */
export function applyThemeClassesToHost(
  host: HTMLElement,
  theme: 'light' | 'dark',
): void {
  host.classList.toggle('dark', theme === 'dark')
  host.classList.toggle('light', theme === 'light')
}

/**
 * Parse an `rgb()` or `rgba()` computed color into its channels, or null
 * when the string carries none (computed colors are rgb/rgba on every
 * engine this content script runs in).
 * @param value The computed color string to parse
 */
function parseRgbChannels(
  value: string | null | undefined,
): [number, number, number] | null {
  if (!value) {
    return null
  }
  const match = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(value)
  if (!match) {
    return null
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

/**
 * Find the element the strip island anchors to for one post article: the
 * action row that carries X's own like button in the logged-in app (the
 * strip mounts as the row's next sibling, below it), and the article
 * itself on the guest surface (guest pages render no action row).
 * @param article The post article to anchor to
 * @param mode Which DOM family the page speaks
 * @returns The anchor element, or null when the app article carries no
 * action row
 */
export function stripAnchorForArticle(
  article: Element,
  mode: SurfaceMode,
): Element | null {
  if (mode === 'guest') {
    return article
  }
  const rows = article.querySelectorAll(Selector.Twitter.Article.actionRow)
  for (const row of rows) {
    if (
      row.querySelector(
        `${Selector.Twitter.Article.likeButton}, ${Selector.Twitter.Article.unlikeButton}`,
      ) !== null
    ) {
      return row
    }
  }
  return null
}

/**
 * The post excerpt recorded with the own-vote ledger entry: the first
 * words of the post text, whitespace collapsed, cut on a word boundary.
 * @param text The post's full text
 * @param maxLength The excerpt ceiling, in characters
 */
export function excerptFromText(text: string, maxLength = 80): string {
  const collapsed = text.replace(/\s+/g, ' ').trim()
  if (collapsed.length <= maxLength) {
    return collapsed
  }
  const cut = collapsed.slice(0, maxLength)
  const lastSpace = cut.lastIndexOf(' ')
  const clipped = lastSpace > 0 ? cut.slice(0, lastSpace) : cut
  return `${clipped.trimEnd()}\u2026`
}

/**
 * The vote amount rendered in XPI, for the strip's price text and the
 * insufficient-funds claim.
 * @param voteAmountSats The configured vote amount, in satoshis
 */
export function priceXPI(voteAmountSats: string): string {
  const xpi = Number(voteAmountSats) / 1_000_000
  return xpi.toLocaleString('en-US', { maximumFractionDigits: 6 })
}

/**
 * The strip's standing price cue, visible in every voting state.
 * @param voteAmountSats The configured vote amount, in satoshis
 */
export function pricePerVoteLabel(voteAmountSats: string): string {
  return `${priceXPI(voteAmountSats)} XPI per vote`
}

/**
 * The human-readable reason a cast failed, for the failure notice's
 * Details disclosure. The background answers a failed cast with the
 * error's message text, so every shape the messaging boundary can deliver
 * reduces to its readable words; a cast that died without a reason gets
 * one sentence that says so.
 * @param raw The thrown or returned cast failure
 */
export function castFailureReason(raw: unknown): string {
  if (raw instanceof Error) {
    return raw.message
  }
  if (typeof raw === 'string' && raw.length > 0) {
    return raw
  }
  return 'The network did not return a reason.'
}

/**
 * The user's persisted vote direction from one post's metadata, or null
 * when the metadata carries no cast vote for this wallet.
 * @param postMeta The persisted per-post metadata
 */
export function voteDirectionFromMeta(
  postMeta: PostMeta | null | undefined,
): VoteDirection | null {
  if (postMeta?.hasWalletUpvoted) {
    return 'endorse'
  }
  if (postMeta?.hasWalletDownvoted) {
    return 'flag'
  }
  return null
}

/**
 * The user's own vote direction on one post from the own-vote ledger, or
 * null when the ledger carries no entry for the post. The ledger appends
 * in cast order, so when a post carries several entries the newest one
 * decides.
 * @param entries The user's own votes, oldest first
 * @param postId The voted post's platform id
 */
export function voteDirectionFromLedger(
  entries: ReadonlyArray<Pick<VoteLedgerEntry, 'postId' | 'direction'>>,
  postId: string,
): VoteDirection | null {
  for (let index = entries.length - 1; index >= 0; index--) {
    const entry = entries[index]
    if (entry && entry.postId === postId) {
      return entry.direction === 'positive' ? 'endorse' : 'flag'
    }
  }
  return null
}

/**
 * The strip's persisted vote for one post: the own-vote ledger first,
 * because the background appends it the instant a cast succeeds while the
 * backend postMeta stays stale until the rank API re-indexes; the
 * persisted metadata as the fallback for votes the ledger does not carry
 * (recorded before the ledger existed). This is the one `voted` input
 * `stripStateFromInputs` reads.
 * @param ledgerEntries The user's own votes, oldest first
 * @param postId The post's platform id
 * @param postMeta The persisted per-post metadata, as last cached
 */
export function voteDirectionForStrip(
  ledgerEntries: ReadonlyArray<Pick<VoteLedgerEntry, 'postId' | 'direction'>>,
  postId: string,
  postMeta: PostMeta | null | undefined,
): VoteDirection | null {
  return (
    voteDirectionFromLedger(ledgerEntries, postId) ??
    voteDirectionFromMeta(postMeta)
  )
}

/** The RANK API error body: an answered request that failed */
export type RankApiErrorBody = { error: string }

/**
 * Read a RANK API response and keep failures distinct from a genuine
 * neutral ranking. A non-2xx status, an error body, or a non-JSON body
 * throws so the caller keeps its prior cached value instead of caching a
 * fabricated neutral fallback.
 * @param response The fetch response to read
 * @returns The parsed success body
 */
export async function readRankApiResponse<T extends object>(response: {
  ok: boolean
  status: number
  json: () => Promise<unknown>
}): Promise<T> {
  if (!response.ok) {
    throw new Error(`RANK API request failed with status ${response.status}`)
  }
  const body = (await response.json()) as T | RankApiErrorBody
  if (
    typeof body === 'object' &&
    body !== null &&
    'error' in body &&
    typeof (body as RankApiErrorBody).error === 'string'
  ) {
    throw new Error((body as RankApiErrorBody).error)
  }
  return body as T
}
