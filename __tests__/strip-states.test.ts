// @vitest-environment jsdom
/**
 * The rank strip's state model on synthetic posts (DEV-633)
 *
 * The strip is the marginal note on X (frames 22 to 31 of the design
 * reference): `LVoteControl` sm plus `LRankSignalBar` in one 74px band,
 * blind until the user's vote, counts and revealed signal after, price and
 * cue visible. Every state the card names is decided by the pure mapping in
 * entrypoints/twitter.content/strip.ts, so these tests pin that mapping,
 * the control and label derivations the component renders from, the tier
 * bands, X's rendered-theme detection, the mount anchor choice, the cast
 * error reduction that feeds the failure notice, and the two rulings that
 * shape the whole widget: only a first vote is blind, and a re-cast or a
 * failure preserves a prior reveal. The reveal's vote source itself is
 * pinned too (DEV-659): the own-vote ledger first, the persisted post
 * metadata as the fallback. The island theme contract is here as well
 * (DEV-653): the host class pair the strips and the blur overlays share,
 * and the content script's wiring that lands the pair on both, read from
 * the source because the entrypoint cannot be imported in a test.
 *
 * Reference: entrypoints/twitter.content/strip.ts
 */

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import {
  applyThemeClassesToHost,
  castFailureReason,
  controlLabelFromStrip,
  controlStateFromStrip,
  countsFromRanking,
  excerptFromText,
  lockedReasonFromStrip,
  pricePerVoteLabel,
  priceXPI,
  rankTierForCounts,
  rankTierFromRatio,
  stripAnchorForArticle,
  stripStateFromInputs,
  voteDirectionFromLedger,
  voteDirectionForStrip,
  voteDirectionFromMeta,
  xThemeFromBackgroundColor,
} from '@/entrypoints/twitter.content/strip'
import type { StripInputs, StripState } from '@/entrypoints/twitter.content/strip'
import type { PostMeta } from '@/entrypoints/background/stores'
import type { VoteLedgerEntry } from '@/entrypoints/background/stores/vote-ledger'
import { isSha256 } from '@/utils/functions'

/** A funded, ready, unvoted app-surface snapshot: the resting baseline */
function restInputs(overrides: Partial<StripInputs> = {}): StripInputs {
  return {
    mode: 'app',
    walletReady: true,
    migrationCompleted: true,
    spendableSats: '500000000',
    voteAmountSats: '100000000',
    voted: null,
    casting: false,
    failure: null,
    counts: null,
    ...overrides,
  }
}

/** The persisted metadata for one cast direction */
function postMetaFor(direction: 'endorse' | 'flag'): PostMeta {
  return {
    hasWalletUpvoted: direction === 'endorse',
    hasWalletDownvoted: direction === 'flag',
    satsUpvoted: '0',
    satsDownvoted: '0',
    txidsUpvoted: [],
    txidsDownvoted: [],
  }
}

const TALLY = { endorse: 24, flag: 3, ratio: 90 }

/** The ledger fields the strip's vote derivation reads, one entry */
function ledgerEntry(
  overrides: Partial<Pick<VoteLedgerEntry, 'postId' | 'direction'>> = {},
): Pick<VoteLedgerEntry, 'postId' | 'direction'> {
  return { postId: 'post-1', direction: 'positive', ...overrides }
}

describe('stripStateFromInputs (the state the strip renders)', () => {
  it('rests blind on a funded wallet with no vote', () => {
    expect(stripStateFromInputs(restInputs())).toEqual({ kind: 'rest' })
  })

  it('renders the guest state above everything on the guest surface', () => {
    expect(
      stripStateFromInputs(
        restInputs({
          mode: 'guest',
          casting: true,
          failure: { direction: 'endorse', reason: 'reject: test' },
        }),
      ),
    ).toEqual({ kind: 'guest' })
  })

  it('renders casting with no reveal for a first vote', () => {
    expect(stripStateFromInputs(restInputs({ casting: true }))).toEqual({
      kind: 'casting',
      reveal: null,
    })
  })

  it('renders casting and preserves a prior reveal on a re-cast', () => {
    expect(
      stripStateFromInputs(
        restInputs({ casting: true, voted: 'endorse', counts: TALLY }),
      ),
    ).toEqual({
      kind: 'casting',
      reveal: { direction: 'endorse', counts: TALLY },
    })
  })

  it('renders failure above the wallet states', () => {
    expect(
      stripStateFromInputs(
        restInputs({
          failure: { direction: 'flag', reason: 'reject: bad-txns' },
          walletReady: false,
        }),
      ),
    ).toEqual({
      kind: 'failure',
      failure: { direction: 'flag', reason: 'reject: bad-txns' },
      reveal: null,
    })
  })

  it('a failed re-cast preserves the prior reveal', () => {
    expect(
      stripStateFromInputs(
        restInputs({
          voted: 'endorse',
          counts: TALLY,
          failure: { direction: 'flag', reason: 'reject: min relay fee not met' },
        }),
      ),
    ).toEqual({
      kind: 'failure',
      failure: { direction: 'flag', reason: 'reject: min relay fee not met' },
      reveal: { direction: 'endorse', counts: TALLY },
    })
  })

  it('renders no-wallet before the balance gate', () => {
    expect(
      stripStateFromInputs(restInputs({ walletReady: false })),
    ).toEqual({ kind: 'no-wallet' })
  })

  it('offers no vote actions until the migration marker lands', () => {
    const pending = stripStateFromInputs(
      restInputs({ migrationCompleted: false }),
    )
    expect(pending).toEqual({ kind: 'no-wallet' })
    expect(controlStateFromStrip(pending)).toBe('locked')
    expect(
      stripStateFromInputs(
        restInputs({ migrationCompleted: false, voted: 'endorse', counts: TALLY }),
      ),
    ).toEqual({ kind: 'no-wallet' })
  })

  it('renders insufficient when the spendable balance is short', () => {
    expect(
      stripStateFromInputs(restInputs({ spendableSats: '99999999' })),
    ).toEqual({ kind: 'insufficient' })
  })

  it('rests when the balance exactly covers the vote amount', () => {
    expect(
      stripStateFromInputs(restInputs({ spendableSats: '100000000' })),
    ).toEqual({ kind: 'rest' })
  })

  it('renders insufficient on an unparseable balance', () => {
    expect(
      stripStateFromInputs(restInputs({ spendableSats: 'not-a-number' })),
    ).toEqual({ kind: 'insufficient' })
  })

  it('reveals a recorded vote with its tally', () => {
    expect(
      stripStateFromInputs(restInputs({ voted: 'endorse', counts: TALLY })),
    ).toEqual({
      kind: 'revealed',
      reveal: { direction: 'endorse', counts: TALLY },
    })
  })

  it('reveals a recorded flag with a tally still in flight as counts-null', () => {
    expect(stripStateFromInputs(restInputs({ voted: 'flag' }))).toEqual({
      kind: 'revealed',
      reveal: { direction: 'flag', counts: null },
    })
  })
})

describe('controlStateFromStrip (the vote control the strip renders)', () => {
  const states: Array<[StripState, string]> = [
    [{ kind: 'rest' }, 'live'],
    [{ kind: 'revealed', reveal: { direction: 'endorse', counts: null } }, 'voted-endorse'],
    [{ kind: 'revealed', reveal: { direction: 'flag', counts: null } }, 'voted-flag'],
    [{ kind: 'casting', reveal: null }, 'locked'],
    [
      {
        kind: 'casting',
        reveal: { direction: 'endorse', counts: null },
      },
      'voted-endorse',
    ],
    [
      {
        kind: 'failure',
        failure: { direction: 'flag', reason: 'reject: test' },
        reveal: null,
      },
      'live',
    ],
    [
      {
        kind: 'failure',
        failure: { direction: 'flag', reason: 'reject: test' },
        reveal: { direction: 'endorse', counts: null },
      },
      'voted-endorse',
    ],
    [{ kind: 'no-wallet' }, 'locked'],
    [{ kind: 'insufficient' }, 'locked'],
    [{ kind: 'guest' }, 'locked'],
  ]

  it.each(states)('maps %j to the %s control state', (state, expected) => {
    expect(controlStateFromStrip(state)).toBe(expected)
  })
})

describe('controlLabelFromStrip and lockedReasonFromStrip (the accessible words)', () => {
  it('names the control per the approved frame labels', () => {
    expect(controlLabelFromStrip({ kind: 'rest' })).toBe('Vote on this post')
    expect(controlLabelFromStrip({ kind: 'casting', reveal: null })).toBe(
      'Voting in progress',
    )
    expect(controlLabelFromStrip({ kind: 'no-wallet' })).toBe(
      'Voting is unavailable',
    )
    expect(controlLabelFromStrip({ kind: 'insufficient' })).toBe(
      'Voting is unavailable',
    )
    expect(
      controlLabelFromStrip({
        kind: 'revealed',
        reveal: { direction: 'endorse', counts: null },
      }),
    ).toBe('Your vote on this post')
    expect(
      controlLabelFromStrip({
        kind: 'failure',
        failure: { direction: 'flag', reason: 'x' },
        reveal: null,
      }),
    ).toBe('Vote on this post')
    expect(
      controlLabelFromStrip({
        kind: 'failure',
        failure: { direction: 'flag', reason: 'x' },
        reveal: { direction: 'endorse', counts: null },
      }),
    ).toBe('Your vote on this post')
  })

  it('gives the locked reasons and leaves the unlocked control unnamed', () => {
    expect(lockedReasonFromStrip({ kind: 'casting', reveal: null })).toBe(
      'Casting vote',
    )
    expect(lockedReasonFromStrip({ kind: 'no-wallet' })).toBe(
      'Set up the wallet to vote',
    )
    expect(lockedReasonFromStrip({ kind: 'insufficient' })).toBe(
      'Insufficient balance',
    )
    expect(lockedReasonFromStrip({ kind: 'rest' })).toBeUndefined()
  })
})

describe('rankTierFromRatio and rankTierForCounts (the canonical bands)', () => {
  it('maps the positive share onto the six sentiment tiers', () => {
    expect(rankTierFromRatio(100)).toBe('green')
    expect(rankTierFromRatio(90)).toBe('green')
    expect(rankTierFromRatio(89)).toBe('lime')
    expect(rankTierFromRatio(80)).toBe('lime')
    expect(rankTierFromRatio(79)).toBe('yellow')
    expect(rankTierFromRatio(70)).toBe('yellow')
    expect(rankTierFromRatio(69)).toBe('amber')
    expect(rankTierFromRatio(60)).toBe('amber')
    expect(rankTierFromRatio(59)).toBe('orange')
    expect(rankTierFromRatio(50)).toBe('orange')
    expect(rankTierFromRatio(49)).toBe('red')
    expect(rankTierFromRatio(0)).toBe('red')
  })

  it('gives no tier to a tally with no votes at all', () => {
    expect(rankTierForCounts({ endorse: 0, flag: 0, ratio: 0 })).toBeUndefined()
    expect(rankTierForCounts({ endorse: 24, flag: 3, ratio: 90 })).toBe('green')
  })
})

describe('countsFromRanking (the revealed tally)', () => {
  it('carries the per-direction counts and the positive share', () => {
    expect(
      countsFromRanking({
        votesPositive: 24,
        votesNegative: 3,
        satsPositive: '2700000000',
        satsNegative: '300000000',
      }),
    ).toEqual({ endorse: 24, flag: 3, ratio: 90 })
  })

  it('carries zero counts for an empty post', () => {
    expect(
      countsFromRanking({
        votesPositive: 0,
        votesNegative: 0,
        satsPositive: '0',
        satsNegative: '0',
      }),
    ).toEqual({ endorse: 0, flag: 0, ratio: 0 })
  })
})

describe('xThemeFromBackgroundColor (X rendered theme, not the OS)', () => {
  it('reads light on X white', () => {
    expect(xThemeFromBackgroundColor('rgb(255, 255, 255)')).toBe('light')
    expect(xThemeFromBackgroundColor('rgba(255, 255, 255, 1)')).toBe('light')
  })

  it('reads dark on X dim', () => {
    expect(xThemeFromBackgroundColor('rgb(21, 32, 43)')).toBe('dark')
  })

  it('reads dark on X lights out', () => {
    expect(xThemeFromBackgroundColor('rgb(0, 0, 0)')).toBe('dark')
  })

  it('falls back to light when the page reports nothing parseable', () => {
    expect(xThemeFromBackgroundColor('transparent')).toBe('light')
    expect(xThemeFromBackgroundColor('')).toBe('light')
    expect(xThemeFromBackgroundColor(null)).toBe('light')
    expect(xThemeFromBackgroundColor(undefined)).toBe('light')
  })
})

describe('applyThemeClassesToHost (the island host class pair)', () => {
  function host(): HTMLElement {
    return document.createElement('lotusia-rank-strip')
  }

  it('lands dark alone for X dark', () => {
    const el = host()
    applyThemeClassesToHost(el, 'dark')
    expect(el.classList.contains('dark')).toBe(true)
    expect(el.classList.contains('light')).toBe(false)
  })

  it('lands light alone for X light, holding the palette against the OS', () => {
    const el = host()
    applyThemeClassesToHost(el, 'light')
    expect(el.classList.contains('light')).toBe(true)
    expect(el.classList.contains('dark')).toBe(false)
  })

  it('re-classes in place when X flips its display setting', () => {
    const el = host()
    applyThemeClassesToHost(el, 'light')
    applyThemeClassesToHost(el, 'dark')
    expect(el.classList.contains('dark')).toBe(true)
    expect(el.classList.contains('light')).toBe(false)
    applyThemeClassesToHost(el, 'light')
    expect(el.classList.contains('light')).toBe(true)
    expect(el.classList.contains('dark')).toBe(false)
  })
})

describe('the island theme wiring (the overlay pairs to X, DEV-653)', () => {
  // The content entrypoint cannot be imported in a test: defining the
  // content script runs its storage reads and attach pass at module load.
  // Like the font contract tests, the wiring is pinned from the source.
  const INDEX_SOURCE = readFileSync(
    path.join(
      path.dirname(fileURLToPath(import.meta.url)),
      '..',
      'entrypoints',
      'twitter.content',
      'index.ts',
    ),
    'utf8',
  )

  it('mounts the blur overlay host on the shared theme set with the strip hosts', () => {
    const overlayMount = INDEX_SOURCE.slice(
      INDEX_SOURCE.indexOf('function mountOverlay'),
      INDEX_SOURCE.indexOf('function revealPost'),
    )
    expect(overlayMount).toContain('THEMED_HOSTS.add(shadowHost)')
    expect(overlayMount).toContain('applyThemeToHost(shadowHost)')
    expect(overlayMount).not.toContain('STRIP_HOSTS')
  })

  it('re-classes every themed host, strips and overlays together, on refreshTheme', () => {
    const refresh = INDEX_SOURCE.slice(
      INDEX_SOURCE.indexOf('function refreshTheme'),
      INDEX_SOURCE.indexOf('async function castVote'),
    )
    expect(refresh).toContain('for (const host of THEMED_HOSTS)')
    expect(refresh).not.toContain('STRIP_HOSTS')
  })

  it('releases overlay hosts from the theme set when their island is disposed', () => {
    const cleanup = INDEX_SOURCE.slice(
      INDEX_SOURCE.indexOf('function registerIslandCleanup'),
      INDEX_SOURCE.indexOf('function disposeIsland'),
    )
    expect(cleanup).toContain('THEMED_HOSTS.delete(ui.shadowHost)')
  })
})

describe('stripAnchorForArticle (the mount anchor)', () => {
  function inlineArticle(html: string): Element {
    const parsed = new DOMParser().parseFromString(html, 'text/html')
    return parsed.querySelector('article') as Element
  }

  const appArticle = inlineArticle(`
    <article data-testid="tweet">
      <div>
        <div role="group">
          <button data-testid="reply"></button>
          <button data-testid="like"></button>
        </div>
        <div role="group">
          <button data-testid="unlike"></button>
        </div>
      </div>
    </article>
  `)

  const unlikeOnlyArticle = inlineArticle(`
    <article data-testid="tweet">
      <div role="group">
        <button data-testid="reply"></button>
        <button data-testid="unlike"></button>
      </div>
    </article>
  `)

  const noLikeArticle = inlineArticle(`
    <article data-testid="tweet">
      <div role="group">
        <button data-testid="reply"></button>
        <button data-testid="share"></button>
      </div>
    </article>
  `)

  const guestArticle = inlineArticle(`
    <article>
      <a href="/alice/status/1835316210">post</a>
    </article>
  `)

  it('anchors the app strip to the action row carrying the like button', () => {
    const anchor = stripAnchorForArticle(appArticle, 'app')
    expect(anchor).not.toBeNull()
    expect(anchor?.querySelector('button[data-testid="like"]')).not.toBeNull()
  })

  it('prefers the row with the like button to a later unlike row', () => {
    const rows = appArticle.querySelectorAll('div[role="group"]')
    expect(stripAnchorForArticle(appArticle, 'app')).toBe(rows[0])
  })

  it('accepts the unlike button as the like family marker', () => {
    const anchor = stripAnchorForArticle(unlikeOnlyArticle, 'app')
    expect(anchor).not.toBeNull()
    expect(anchor?.querySelector('button[data-testid="unlike"]')).not.toBeNull()
  })

  it('anchors nothing when the app article carries no like-family row', () => {
    const noActionRow = inlineArticle('<article><p>text only</p></article>')
    const groupWithoutLike = inlineArticle(`
      <article><div role="group"><button data-testid="reply"></button></div></article>
    `)
    expect(stripAnchorForArticle(noActionRow, 'app')).toBeNull()
    expect(stripAnchorForArticle(groupWithoutLike, 'app')).toBeNull()
    expect(stripAnchorForArticle(noLikeArticle, 'app')).toBeNull()
  })

  it('anchors the guest strip to the article itself', () => {
    expect(stripAnchorForArticle(guestArticle, 'guest')).toBe(guestArticle)
  })
})

describe('castFailureReason (the error propagation to Details)', () => {
  it('carries the background error message verbatim', () => {
    expect(
      castFailureReason(
        new Error('reject: min relay fee not met (code 66)'),
      ),
    ).toBe('reject: min relay fee not met (code 66)')
    expect(castFailureReason('reject: bad-txns-in-belowout')).toBe(
      'reject: bad-txns-in-belowout',
    )
  })

  it('never hands the notice an unreadable reason', () => {
    expect(castFailureReason('')).toBe('The network did not return a reason.')
    expect(castFailureReason(undefined)).toBe(
      'The network did not return a reason.',
    )
    expect(castFailureReason({ code: 66 })).toBe(
      'The network did not return a reason.',
    )
  })

  it('leaves the success path to the txid shape', () => {
    const txid = 'a'.repeat(64)
    expect(isSha256(txid)).toBe(true)
    expect(isSha256('reject: min relay fee not met')).toBe(false)
  })
})

describe('excerptFromText (the own-vote ledger excerpt)', () => {
  it('passes a short post through with whitespace collapsed', () => {
    expect(excerptFromText('  A short\npost   body  ')).toBe(
      'A short post body',
    )
  })

  it('cuts a long post on a word boundary with an ellipsis', () => {
    const text =
      'The news bulletin goes to every new wallet this month and it keeps going well past the ceiling we allow'
    const excerpt = excerptFromText(text, 80)
    expect(excerpt.length).toBeLessThanOrEqual(81)
    expect(excerpt.endsWith('\u2026')).toBe(true)
    expect(excerpt.startsWith('The news bulletin')).toBe(true)
    expect(excerpt.endsWith('well\u2026')).toBe(true)
  })

  it('cuts without a word boundary rather than losing the ceiling', () => {
    const text = 'a'.repeat(90)
    const excerpt = excerptFromText(text, 80)
    expect(excerpt.startsWith('a'.repeat(80))).toBe(true)
    expect(excerpt.endsWith('\u2026')).toBe(true)
  })
})

describe('priceXPI and pricePerVoteLabel (the visible price)', () => {
  it('renders the configured vote amount without trailing zeros', () => {
    expect(priceXPI('100000000')).toBe('100')
    expect(pricePerVoteLabel('100000000')).toBe('100 XPI per vote')
    expect(priceXPI('150000000')).toBe('150')
  })
})

describe('voteDirectionFromMeta (the persisted vote)', () => {
  it('reads the recorded direction from the post metadata', () => {
    expect(voteDirectionFromMeta(postMetaFor('endorse'))).toBe('endorse')
    expect(voteDirectionFromMeta(postMetaFor('flag'))).toBe('flag')
    expect(voteDirectionFromMeta(null)).toBeNull()
    expect(voteDirectionFromMeta(undefined)).toBeNull()
  })
})

describe('voteDirectionFromLedger (the own-vote ledger read)', () => {
  it('reads the direction of the newest entry for the post', () => {
    expect(
      voteDirectionFromLedger(
        [
          ledgerEntry({ postId: 'post-9', direction: 'negative' }),
          ledgerEntry({ postId: 'post-1', direction: 'positive' }),
        ],
        'post-1',
      ),
    ).toBe('endorse')
  })

  it('lets a newer entry for the same post supersede an older one', () => {
    expect(
      voteDirectionFromLedger(
        [
          ledgerEntry({ direction: 'positive' }),
          ledgerEntry({ direction: 'negative' }),
        ],
        'post-1',
      ),
    ).toBe('flag')
  })

  it('reads null when the ledger carries no entry for the post', () => {
    expect(
      voteDirectionFromLedger([ledgerEntry({ postId: 'post-9' })], 'post-1'),
    ).toBeNull()
    expect(voteDirectionFromLedger([], 'post-1')).toBeNull()
  })
})

describe('voteDirectionForStrip (ledger first, metadata fallback)', () => {
  it('derives the vote from the ledger entry alone', () => {
    expect(
      voteDirectionForStrip(
        [ledgerEntry({ direction: 'negative' })],
        'post-1',
        null,
      ),
    ).toBe('flag')
  })

  it('falls back to the persisted metadata the ledger does not carry', () => {
    expect(voteDirectionForStrip([], 'post-1', postMetaFor('endorse'))).toBe(
      'endorse',
    )
    expect(voteDirectionForStrip([], 'post-1', null)).toBeNull()
  })

  it('prefers the ledger while the not-yet-reindexed metadata disagrees', () => {
    // The DEV-659 shape: the cast succeeded and the ledger holds the vote,
    // while the backend postMeta still reads the other direction or nothing
    expect(
      voteDirectionForStrip(
        [ledgerEntry({ direction: 'positive' })],
        'post-1',
        postMetaFor('flag'),
      ),
    ).toBe('endorse')
    expect(
      voteDirectionForStrip(
        [ledgerEntry({ direction: 'positive' })],
        'post-1',
        null,
      ),
    ).toBe('endorse')
  })
})

describe('the strip reveal derives from the ledger (DEV-659)', () => {
  it('renders the vote-confirmed reveal from a ledger entry with no cached tally', () => {
    const voted = voteDirectionForStrip(
      [ledgerEntry({ direction: 'positive' })],
      'post-1',
      null,
    )
    expect(stripStateFromInputs(restInputs({ voted }))).toEqual({
      kind: 'revealed',
      reveal: { direction: 'endorse', counts: null },
    })
  })

  it('renders the full reveal once the tally is cached', () => {
    const voted = voteDirectionForStrip(
      [ledgerEntry({ direction: 'positive' })],
      'post-1',
      null,
    )
    expect(stripStateFromInputs(restInputs({ voted, counts: TALLY }))).toEqual(
      {
        kind: 'revealed',
        reveal: { direction: 'endorse', counts: TALLY },
      },
    )
  })

  it('carries the ledger reveal through the cast-in-flight state the append lands in', () => {
    // The background appends while the content script still reports the
    // cast in flight, so the casting state must hold the ledger reveal and
    // a first vote must not stay blind until the cast resolves
    const voted = voteDirectionForStrip(
      [ledgerEntry({ direction: 'positive' })],
      'post-1',
      null,
    )
    expect(
      stripStateFromInputs(restInputs({ voted, casting: true })),
    ).toEqual({
      kind: 'casting',
      reveal: { direction: 'endorse', counts: null },
    })
  })

  it('falls back to the metadata reveal for a vote the ledger does not carry', () => {
    const voted = voteDirectionForStrip([], 'post-1', postMetaFor('flag'))
    expect(stripStateFromInputs(restInputs({ voted }))).toEqual({
      kind: 'revealed',
      reveal: { direction: 'flag', counts: null },
    })
  })

  it('stays blind when neither the ledger nor the metadata carries a vote', () => {
    const voted = voteDirectionForStrip([], 'post-1', null)
    expect(stripStateFromInputs(restInputs({ voted }))).toEqual({
      kind: 'rest',
    })
  })
})
