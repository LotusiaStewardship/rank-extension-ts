/**
 * The host avatar badge (DEV-635)
 *
 * The ring and dot around a profile's avatar are host-page chrome whose one
 * input is the user's own-vote ledger (DEV-629): a neutral ring until the
 * wallet's own vote on a post by that profile, a colored ring plus a dot
 * after, per profile. These tests pin the pure state derivation in
 * utils/avatar-badge.ts, the two accessible sentences, and the stylesheet
 * contract in the host effects sheet: the sentiment ladder is gone, both
 * badge states style the ring, and the dot renders only on a revealed
 * profile.
 *
 * Reference: utils/avatar-badge.ts, entrypoints/twitter.content/host-effects.css
 */

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  AVATAR_BADGE_ATTRIBUTE,
  HOST_THEME_ATTRIBUTE,
  avatarBadgeLabel,
  avatarBadgeStateForProfile,
} from '@/utils/avatar-badge'

/** Two ledger entries covering both directions, on distinct profiles */
const LEDGER = [
  {
    postId: '1',
    profileId: 'wren.okada',
    direction: 'positive' as const,
    amountSats: 100_000_000,
    targetExcerpt: 'The news bulletin goes to every new wallet.',
    timestamp: '2026-12-12T00:00:00.000Z',
    txid: `${'a'.repeat(64)}`,
  },
  {
    postId: '2',
    profileId: 'm.graves',
    direction: 'negative' as const,
    amountSats: 100_000_000,
    targetExcerpt: 'Guaranteed returns on your Lotus.',
    timestamp: '2026-12-12T01:00:00.000Z',
    txid: `${'b'.repeat(64)}`,
  },
]

/** The host-effects stylesheet, read straight from source */
const HOST_EFFECTS_CSS = readFileSync(
  new URL('../entrypoints/twitter.content/host-effects.css', import.meta.url),
  'utf8',
)

describe('avatarBadgeStateForProfile', () => {
  it('is neutral on an empty ledger: the badge starts as the neutral ring', () => {
    expect(avatarBadgeStateForProfile([], 'wren.okada')).toBe('neutral')
  })

  it('is neutral when the ledger carries no vote for this profile', () => {
    expect(avatarBadgeStateForProfile(LEDGER, 'someone.else')).toBe('neutral')
  })

  it('is revealed when the wallet voted on a post by this profile', () => {
    expect(avatarBadgeStateForProfile(LEDGER, 'wren.okada')).toBe('revealed')
    expect(avatarBadgeStateForProfile(LEDGER, 'm.graves')).toBe('revealed')
  })

  it('matches the profile case-insensitively, like X handles', () => {
    expect(avatarBadgeStateForProfile(LEDGER, 'Wren.Okada')).toBe('revealed')
  })

  it('is neutral for an empty profile id, whatever the ledger holds', () => {
    expect(avatarBadgeStateForProfile(LEDGER, '')).toBe('neutral')
  })

  it('is per profile: the vote on one profile never reveals another', () => {
    const oneVote = LEDGER.slice(0, 1)
    expect(avatarBadgeStateForProfile(oneVote, 'wren.okada')).toBe('revealed')
    expect(avatarBadgeStateForProfile(oneVote, 'm.graves')).toBe('neutral')
  })

  it('an append re-derives the badge: neutral before the entry, revealed after', () => {
    // The realtime contract the ledger watcher serves (DEV-635, DEV-659):
    // the background appends on cast success, and the next derivation pass
    // over the grown ledger reads the new state
    expect(avatarBadgeStateForProfile(LEDGER, 'n.vale')).toBe('neutral')
    const appended = [
      ...LEDGER,
      {
        postId: '3',
        profileId: 'n.vale',
        direction: 'positive' as const,
        amountSats: 100_000_000,
        targetExcerpt: 'A first post by a new voice.',
        timestamp: '2026-12-12T02:00:00.000Z',
        txid: `${'c'.repeat(64)}`,
      },
    ]
    expect(avatarBadgeStateForProfile(appended, 'n.vale')).toBe('revealed')
  })
})

describe('avatarBadgeLabel', () => {
  it('names the neutral state with the hidden-until-vote sentence', () => {
    expect(avatarBadgeLabel('neutral')).toBe(
      'Reputation hidden until you vote on one of their posts',
    )
  })

  it('names the revealed state with the own-vote sentence', () => {
    expect(avatarBadgeLabel('revealed')).toBe(
      'Revealed by your vote on one of their posts',
    )
  })

  it('never judges the profile: no poor-reputation copy in either sentence', () => {
    for (const state of ['neutral', 'revealed'] as const) {
      expect(avatarBadgeLabel(state).toLowerCase()).not.toContain(
        'poor reputation',
      )
    }
  })
})

describe('badge stylesheet contract', () => {
  it('carries the badge state attribute the content script sets', () => {
    expect(AVATAR_BADGE_ATTRIBUTE).toBe('data-rank-badge')
    expect(HOST_EFFECTS_CSS).toContain(`[${AVATAR_BADGE_ATTRIBUTE}='neutral']`)
    expect(HOST_EFFECTS_CSS).toContain(`[${AVATAR_BADGE_ATTRIBUTE}='revealed']`)
  })

  it('has no sentiment ladder: no ratio attribute, no per-ratio colors', () => {
    expect(HOST_EFFECTS_CSS).not.toContain('data-vote-ratio')
    expect(HOST_EFFECTS_CSS).not.toContain('--rank-sentiment')
  })

  it('styles the neutral ring from the neutral attribute value', () => {
    expect(HOST_EFFECTS_CSS).toContain(`[${AVATAR_BADGE_ATTRIBUTE}='neutral']::before`)
    expect(HOST_EFFECTS_CSS).toContain('--rank-badge-ring-neutral')
  })

  it('styles the revealed ring and dot only from the revealed attribute value', () => {
    expect(HOST_EFFECTS_CSS).toContain(
      `[${AVATAR_BADGE_ATTRIBUTE}='revealed']::before`,
    )
    expect(HOST_EFFECTS_CSS).toContain(
      `[${AVATAR_BADGE_ATTRIBUTE}='revealed']::after`,
    )
  })

  it('pins the rank roles of the design model: neutral slate, reveal green in both modes', () => {
    // The neutral ring is the model's --border-strong (both modes)
    expect(HOST_EFFECTS_CSS).toContain('--rank-badge-ring-neutral: #6e7486')
    // The reveal is the model's --rank-positive (light and dark)
    expect(HOST_EFFECTS_CSS).toContain('--rank-badge-revealed: #006f44')
    expect(HOST_EFFECTS_CSS).toContain('--rank-badge-revealed: #83d5a6')
  })

  it('reads the rendered X theme for the halo, not the OS scheme', () => {
    // The content script lands X's theme as data-rank-theme on the document
    // element; the badge palette keys its dark pairing off that attribute
    expect(HOST_EFFECTS_CSS).toContain(`[${HOST_THEME_ATTRIBUTE}='dark'] .avatar-reputation`)
    // The halo is the page background: light base, dark override, two declarations
    expect(HOST_EFFECTS_CSS).toContain('--rank-badge-halo: #ffffff')
    expect(HOST_EFFECTS_CSS).toContain('--rank-badge-halo: #000000')
    expect(HOST_EFFECTS_CSS.match(/--rank-badge-halo:/g)).toHaveLength(2)
  })

  it('reads the rendered X theme for the blurred background, not the OS scheme', () => {
    // The blurred post's palette pairs with the same attribute the halo
    // uses: light base, dark override, two declarations
    expect(HOST_EFFECTS_CSS).toContain(`[${HOST_THEME_ATTRIBUTE}='dark'] .blurred`)
    expect(HOST_EFFECTS_CSS).toContain('--rank-blurred-background-color: white')
    expect(HOST_EFFECTS_CSS).toContain('--rank-blurred-background-color: black')
    expect(HOST_EFFECTS_CSS.match(/--rank-blurred-background-color:/g)).toHaveLength(2)
    // The sheet's theming is fully attribute-keyed: no OS scheme media query remains
    expect(HOST_EFFECTS_CSS).not.toContain('prefers-color-scheme')
  })

  it('hides the dot by default, so a bare badge class renders nothing', () => {
    expect(HOST_EFFECTS_CSS).toMatch(
      /\.avatar-reputation::after,\s*\.popup-avatar-reputation::after[^{]*\{\s*display: none;/,
    )
  })
})
