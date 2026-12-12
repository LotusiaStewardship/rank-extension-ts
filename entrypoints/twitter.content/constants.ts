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
 * The custom element that hosts the post vote controls island's shadow root.
 * One mount per post action row, appended as the row's last child.
 */
export const VOTE_CONTROLS_HOST_TAG = 'lotusia-post-vote-controls'

/** Selector matching every shadow-root island host this entrypoint injects */
export const ISLAND_HOST_SELECTOR = `${OVERLAY_HOST_TAG}, ${VOTE_CONTROLS_HOST_TAG}`

/**
 * Attribute set on an action row once its vote controls island is mounted, so
 * reprocessing the row never mounts a second island on it.
 */
export const VOTE_ROW_MARKER_ATTRIBUTE = 'data-rank-vote-controls'
