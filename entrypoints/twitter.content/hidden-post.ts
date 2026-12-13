/**
 * Copyright 2025 The Lotusia Stewardship
 * Github: https://github.com/LotusiaStewardship
 * License: MIT
 */

/**
 * The hidden-post card's DOM mechanics (DEV-662), pure and unit testable.
 *
 * Auto-hide keeps the post target in the DOM and blanks its contents
 * instead of removing the element, so thread structure survives the hide:
 * a reply under a hidden post still reads as a reply. The host-effects
 * stylesheet carries the visual half (the `HIDDEN_POST_CLASS` rule blanks
 * the target's children and leaves the card island the only visible
 * content); the functions here carry the state half, the same split the
 * strip's state model takes. The card island itself mounts in the content
 * entrypoint, which owns the shadow-root lifecycle.
 */
import type { SurfaceMode } from './strip'
import { stripAnchorForArticle } from './strip'
import { HIDDEN_POST_CLASS, STRIP_ANCHOR_MARKER_ATTRIBUTE } from './constants'

/**
 * Mark a post target hidden: the class tells the host-effects stylesheet to
 * blank the target's contents and leave the card island visible. The
 * element and its subtree stay in the DOM.
 * @param element The post target (the timeline cell on the app, the article
 * on guest pages)
 */
export function hidePostElement(element: HTMLElement): void {
  element.classList.add(HIDDEN_POST_CLASS)
}

/**
 * Clear a post target's hidden state so its contents render in place again.
 * The ad leg's `hidden` class is removed with it, because a target can carry
 * both and this state's unhide is the pipeline's one unhide path.
 * @param element The post target
 */
export function unhidePostElement(element: HTMLElement): void {
  element.classList.remove(HIDDEN_POST_CLASS)
  element.classList.remove('hidden')
}

/**
 * True while the post target carries the hidden state class, the one check
 * the pipeline gates its strip mount on.
 * @param element The post target
 */
export function isPostHidden(element: HTMLElement): boolean {
  return element.classList.contains(HIDDEN_POST_CLASS)
}

/**
 * Release a post's strip anchor so the rank strip island can mount again
 * after a show: the hide path disposes the mounted island and clears the
 * anchor marker this way, because the marker is what keeps reprocessing
 * from mounting a second island. A post without an anchor (no action row
 * on the app) costs nothing.
 * @param article The post article whose strip anchor to release
 * @param mode Which DOM family the page speaks
 * @returns The anchor element, or null when the article carries none
 */
export function releaseStripAnchor(
  article: Element,
  mode: SurfaceMode,
): Element | null {
  const anchor = stripAnchorForArticle(article, mode)
  anchor?.removeAttribute(STRIP_ANCHOR_MARKER_ATTRIBUTE)
  return anchor
}
