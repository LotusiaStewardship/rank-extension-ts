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

/** Selector matching every shadow-root island host this entrypoint injects */
export const ISLAND_HOST_SELECTOR = `${OVERLAY_HOST_TAG}, ${RANK_STRIP_HOST_TAG}`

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
