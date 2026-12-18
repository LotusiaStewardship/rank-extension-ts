/**
 * The host avatar badge (DEV-635).
 *
 * The ring and dot around a profile's avatar are host-page chrome (the design
 * model has no avatar ring; design reference frame 31), and their one input is
 * the user's own-vote ledger (DEV-629): a profile stays a neutral ring until
 * the wallet's own paid vote on a post by that profile lands in the ledger,
 * and that one vote reveals the profile everywhere its avatar renders. The
 * reveal is per profile, never per post, and it carries no sentiment before
 * the vote: no profile ranking, no ratio, no count, no tier.
 */

/** The two states the host-effects stylesheet styles on the avatar container */
export type AvatarBadgeState = 'neutral' | 'revealed'

/**
 * The attribute the content script sets on X's avatar container to carry the
 * badge state. The host-effects stylesheet keys the ring color and the dot
 * off this attribute; an avatar without it renders with no badge at all.
 */
export const AVATAR_BADGE_ATTRIBUTE = 'data-rank-badge'

/**
 * The attribute the content script keeps on the document element carrying
 * X's rendered theme ('light' | 'dark', the strip's signal). The
 * host-effects stylesheet keys the badge's theme pairing off it, so the
 * halo and the reveal color follow X's own light, dim, and lights out.
 */
export const HOST_THEME_ATTRIBUTE = 'data-rank-theme'

/**
 * The badge's accessible name, the sentence itself (frame 31: no sentiment
 * color, no count; the sentence is the name). Carried on the avatar container
 * as `aria-label` by the content script.
 */
export const AVATAR_BADGE_LABELS: Record<AvatarBadgeState, string> = {
  neutral: 'Reputation hidden until you vote on one of their posts',
  revealed: 'Revealed by your vote on one of their posts',
}

/**
 * Derive one profile's badge state from the own-vote ledger.
 *
 * `revealed` when any ledger entry (the wallet's own paid votes, free neutral
 * outputs never enter the ledger) names this profile, `neutral` otherwise.
 * Handles are case-insensitive on X, so the match is too.
 * @param ledgerEntries The user's own votes; any object carrying `profileId` fits, so callers pass the ledger's entries directly
 * @param profileId The profile the avatar belongs to
 * @returns The badge state for every avatar of this profile on the page
 */
export function avatarBadgeStateForProfile(
  ledgerEntries: ReadonlyArray<{ profileId: string }>,
  profileId: string,
): AvatarBadgeState {
  const needle = profileId.toLowerCase()
  const voted =
    needle !== '' &&
    ledgerEntries.some(entry => entry.profileId.toLowerCase() === needle)
  return voted ? 'revealed' : 'neutral'
}

/**
 * The badge's accessible sentence for a state.
 * @param state The badge state
 * @returns The sentence carried on the avatar container
 */
export function avatarBadgeLabel(state: AvatarBadgeState): string {
  return AVATAR_BADGE_LABELS[state]
}
