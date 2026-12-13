// @vitest-environment jsdom
/**
 * The hidden-post DOM mechanics on saved fixtures (DEV-662).
 *
 * Auto-hide keeps the post target in the DOM and blanks its contents
 * instead of removing the element, so thread structure survives the hide:
 * a reply under a hidden post still reads as a reply. These tests load the
 * saved post fixtures, drive the same element functions the pipeline uses
 * (entrypoints/twitter.content/hidden-post.ts), and pin the contract the
 * visual half depends on: the host-effects stylesheet blanks the hidden
 * target's children and leaves the card island the only visible content,
 * the card host is registered so a post X removes takes its island with it,
 * and the strip anchor a hide released can mount again on a show.
 *
 * Reference: entrypoints/twitter.content/hidden-post.ts,
 * entrypoints/twitter.content/host-effects.css,
 * entrypoints/twitter.content/constants.ts
 */

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import {
  hidePostElement,
  isPostHidden,
  releaseStripAnchor,
  unhidePostElement,
} from '@/entrypoints/twitter.content/hidden-post'
import {
  HIDDEN_POST_CARD_HOST_TAG,
  HIDDEN_POST_CLASS,
  ISLAND_HOST_SELECTOR,
  STRIP_ANCHOR_MARKER_ATTRIBUTE,
} from '@/entrypoints/twitter.content/constants'
import { Selector } from '@/entrypoints/twitter.content/dom'

const fixturesDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'fixtures',
)

function parseFixture(name: string): Document {
  const html = readFileSync(path.join(fixturesDir, name), 'utf8')
  return new DOMParser().parseFromString(html, 'text/html')
}

/** The logged-in cell target: the wrapper the pipeline hides (app mode) */
function fixtureCell(): HTMLElement {
  return parseFixture('tweet-article.html').querySelector(
    Selector.Twitter.Article.cell,
  ) as HTMLElement
}

/** The guest article target: the element the pipeline hides (guest mode) */
function fixtureGuestArticle(): HTMLElement {
  return parseFixture('guest-article.html').querySelector(
    Selector.Twitter.Guest.article,
  ) as HTMLElement
}

describe('hidePostElement keeps the element', () => {
  it('marks the target hidden while the subtree stays in the DOM', () => {
    const cell = fixtureCell()
    hidePostElement(cell)
    expect(isPostHidden(cell)).toBe(true)
    expect(cell.querySelector(Selector.Twitter.Article.tweet)).not.toBeNull()
    expect(cell.textContent).toContain('Hello from the fixture timeline')
  })

  it('marks the guest article hidden the same way', () => {
    const article = fixtureGuestArticle()
    hidePostElement(article)
    expect(isPostHidden(article)).toBe(true)
    expect(article.isConnected).toBe(true)
  })
})

describe('unhidePostElement restores the contents', () => {
  it('clears the hidden state class so the contents render in place', () => {
    const cell = fixtureCell()
    hidePostElement(cell)
    unhidePostElement(cell)
    expect(isPostHidden(cell)).toBe(false)
    expect(cell.classList.contains(HIDDEN_POST_CLASS)).toBe(false)
    expect(cell.querySelector(Selector.Twitter.Article.tweet)).not.toBeNull()
  })

  it('clears the ad leg class with it, the pipeline one unhide path', () => {
    const cell = fixtureCell()
    cell.classList.add('hidden')
    hidePostElement(cell)
    unhidePostElement(cell)
    expect(cell.classList.contains('hidden')).toBe(false)
    expect(isPostHidden(cell)).toBe(false)
  })
})

describe('the hide releases the strip anchor', () => {
  it('clears the action row marker so the strip can mount again', () => {
    const article = fixtureCell().querySelector(
      Selector.Twitter.Article.tweet,
    ) as Element
    const row = article.querySelector(
      Selector.Twitter.Article.actionRow,
    ) as HTMLElement
    row.setAttribute(STRIP_ANCHOR_MARKER_ATTRIBUTE, '')
    const anchor = releaseStripAnchor(article, 'app')
    expect(anchor).toBe(row)
    expect(row.hasAttribute(STRIP_ANCHOR_MARKER_ATTRIBUTE)).toBe(false)
  })

  it('releases the guest article anchor the same way', () => {
    const article = fixtureGuestArticle()
    article.setAttribute(STRIP_ANCHOR_MARKER_ATTRIBUTE, '')
    const anchor = releaseStripAnchor(article, 'guest')
    expect(anchor).toBe(article)
    expect(article.hasAttribute(STRIP_ANCHOR_MARKER_ATTRIBUTE)).toBe(false)
  })

  it('returns null for a post with no strip anchor, costing nothing', () => {
    const parsed = parseFixture('tweet-article.html')
    const article = parsed.querySelector(
      Selector.Twitter.Article.tweet,
    ) as Element
    article
      .querySelector(Selector.Twitter.Article.actionRow)
      ?.removeAttribute('role')
    expect(releaseStripAnchor(article, 'app')).toBeNull()
  })
})

describe('the stylesheet contract the hide depends on', () => {
  const css = readFileSync(
    path.join(
      path.dirname(fileURLToPath(import.meta.url)),
      '..',
      'entrypoints',
      'twitter.content',
      'host-effects.css',
    ),
    'utf8',
  )

  it('blanks the hidden target own children, the card excepted', () => {
    const blanking = `.${HIDDEN_POST_CLASS} > :not(${HIDDEN_POST_CARD_HOST_TAG})`
    const ruleAt = css.indexOf(blanking)
    expect(ruleAt).toBeGreaterThan(-1)
    const rule = css.slice(ruleAt, css.indexOf('}', ruleAt))
    expect(rule).toContain('display: none !important')
  })

  it('leaves the card island the only visible content', () => {
    const cardRuleAt = css.indexOf(`.${HIDDEN_POST_CLASS} ${HIDDEN_POST_CARD_HOST_TAG}`)
    expect(cardRuleAt).toBeGreaterThan(-1)
    const rule = css.slice(cardRuleAt, css.indexOf('}', cardRuleAt))
    expect(rule).toContain('display: block')
  })

  it('registers the card host so a removed post takes its island', () => {
    expect(ISLAND_HOST_SELECTOR).toContain(HIDDEN_POST_CARD_HOST_TAG)
    const cell = fixtureCell()
    const host = document.createElement(HIDDEN_POST_CARD_HOST_TAG)
    cell.appendChild(host)
    // the removal pass disposes islands with this exact query
    expect(cell.querySelectorAll(ISLAND_HOST_SELECTOR)).toHaveLength(1)
  })
})
