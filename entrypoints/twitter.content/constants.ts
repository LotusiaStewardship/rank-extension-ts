/**
 * Copyright 2025 The Lotusia Stewardship
 * Github: https://github.com/LotusiaStewardship
 * License: MIT
 */

/** How long a cached post or profile entry is trusted before a refetch */
export const CACHE_POST_ENTRY_EXPIRE_TIME = 5_000

/**
 * The custom element that hosts the blurred-post overlay widget's shadow root.
 * One mount per blurred post, appended as the blurred element's last child.
 */
export const OVERLAY_HOST_TAG = 'lotusia-blurred-post-overlay'

/**
 * The custom element that hosts the post rank strip island's shadow root.
 * One mount per post, below the post's action row on the logged-in app and
 * as the article's last child on the guest surface.
 */
export const RANK_STRIP_HOST_TAG = 'lotusia-post-rank-strip'

/**
 * The custom element that hosts the hidden-post card's shadow root. One
 * mount per auto-hidden post, appended as the hidden post target's last
 * child: the target stays in the thread, its contents are blanked, and the
 * card renders in their place (DEV-662).
 */
export const HIDDEN_POST_CARD_HOST_TAG = 'lotusia-hidden-post-card'

/**
 * The class that marks a post target auto-hidden. The host-effects
 * stylesheet blanks the target's own children under this class and leaves
 * the card island the only visible content. The element itself stays in the
 * DOM, so thread structure survives the hide (DEV-662); the ad leg's
 * `hidden` class keeps its full-removal behavior.
 */
export const HIDDEN_POST_CLASS = 'rank-hidden'

/** Selector matching every shadow-root island host this entrypoint injects */
export const ISLAND_HOST_SELECTOR = `${OVERLAY_HOST_TAG}, ${RANK_STRIP_HOST_TAG}, ${HIDDEN_POST_CARD_HOST_TAG}`

/**
 * Attribute set on the element a rank strip anchors to (the action row on
 * the app, the article on guest pages) once the strip is mounted, so
 * reprocessing never mounts a second strip on the same anchor.
 */
export const STRIP_ANCHOR_MARKER_ATTRIBUTE = 'data-rank-strip-anchor'

/**
 * Destination of the strip's How voting works link: the public dashboard
 * origin the extension protocol already trusts (ADR-0011), which carries
 * the public explanation of Vote-to-Reveal.
 */
export const HOW_VOTING_URL = 'https://web.lotusia.org'
