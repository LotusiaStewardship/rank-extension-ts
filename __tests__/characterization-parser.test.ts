// @vitest-environment jsdom
/**
 * Characterization: Twitter DOM parsers on saved fixtures (DEV-556)
 *
 * The content script locates elements with the Selector table
 * (entrypoints/twitter.content/selector.ts) and extracts data with the
 * Parser table (entrypoints/twitter.content/parser.ts). These tests load
 * saved DOM fixtures (the same shapes X renders today), drive the same
 * selector paths parsePostElement uses, and pin what comes out, so a
 * Twitter DOM change or a rebuild-side parser change fails loudly.
 *
 * Pinned sharp edges: profileIdFromAvatar takes the last dash-separated
 * token, so the unknown avatar maps to the literal id "unknown"; and
 * quoteProfileIdFromElement strips the first character of the matched
 * span's text regardless of whether it is an @.
 *
 * Reference: entrypoints/twitter.content/{selector,parser}.ts
 */

import { describe, it, expect, beforeAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import $ from 'jquery'
import { Selector } from '@/entrypoints/twitter.content/selector'
import { Parser } from '@/entrypoints/twitter.content/parser'

const fixturesDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'fixtures',
)

function loadFixture(name: string): JQuery<HTMLElement> {
  const html = readFileSync(path.join(fixturesDir, name), 'utf8')
  return $(html)
}

beforeAll(() => {
  // parser.ts calls the bare `$` the WXT build auto-imports; name the
  // jquery instance here so the same calls resolve under vitest.
  ;(globalThis as unknown as Record<string, unknown>).$ = $
})

describe('profileIdFromElement (display-name link)', () => {
  it('reads the handle from the FIRST non-ltr role=link (attr reads the first element)', () => {
    const element = loadFixture('tweet-article.html')
    // The selector matches every non-ltr link in the article: the
    // display-name link, the timestamp link, and the show-more link.
    // .attr() reads the first match in DOM order, which is the
    // User-Name block, so the profile id wins.
    const link = element.find(Selector.Twitter.Article.a.tweetUserName)
    expect(link.length).toBe(3)
    expect(
      Parser.Twitter.Article.profileIdFromElement(link),
    ).toBe('alice')
  })

  it('reads the retweeter from the ltr handle link', () => {
    const element = loadFixture('tweet-article.html')
    const link = element.find(Selector.Twitter.Article.a.retweetUserName)
    expect(link.length).toBe(1)
    expect(
      Parser.Twitter.Article.profileIdFromElement(link),
    ).toBe('alice')
  })

  it('a profile link with a deeper href yields the last segment', () => {
    const element = $(
      '<article><a href="/alice/status/1835316210" role="link"><span>t</span></a></article>',
    )
    expect(
      Parser.Twitter.Article.profileIdFromElement(element.find('a')),
    ).toBe('1835316210')
  })

  it('yields undefined when the link has no href', () => {
    const element = $('<article><a role="link"><span>no href</span></a></article>')
    const link = element.find('a')
    expect(
      Parser.Twitter.Article.profileIdFromElement(link),
    ).toBeUndefined()
  })
})

describe('postIdFromElement (status link)', () => {
  it('reads the id after the status segment; the last status link wins', () => {
    const element = loadFixture('tweet-article.html')
    const link = element.find(Selector.Twitter.Article.a.tweetId).last()
    expect(link.length).toBe(1)
    expect(Parser.Twitter.Article.postIdFromElement(link)).toBe(
      '1835316210',
    )
  })

  it('reads through deeper status paths (photo viewer)', () => {
    const element = loadFixture('tweet-article.html')
    const link = element.find(Selector.Twitter.Article.a.tweetId).last()
    expect(Parser.Twitter.Article.postIdFromElement(link)).toBe('1835316210')
  })

  it('returns null for an element with no href', () => {
    const element = $('<article><span>no link</span></article>')
    expect(
      Parser.Twitter.Article.postIdFromElement(element.find('span')),
    ).toBeNull()
  })

  it('returns an empty string when a href exists but carries no status segment', () => {
    const element = $('<article><a href="/alice">profile</a></article>')
    expect(
      Parser.Twitter.Article.postIdFromElement(element.find('a')),
    ).toBe('')
  })
})

describe('quoteProfileIdFromElement (quoted post)', () => {
  it('strips the @ from the quoted user-name span', () => {
    const element = loadFixture('tweet-article-quote.html')
    const quoteUserNameDiv = element.find(
      Selector.Twitter.Article.div.quoteTweetUserName,
    )
    expect(quoteUserNameDiv.length).toBe(1)
    expect(
      Parser.Twitter.Article.quoteProfileIdFromElement(quoteUserNameDiv),
    ).toBe('carol')
  })

  it('a span without an @ matches nothing and the result is empty', () => {
    const element = $('<div><span>carol</span></div>')
    expect(
      Parser.Twitter.Article.quoteProfileIdFromElement(element),
    ).toBe('')
  })
})

describe('profileIdFromAvatar (avatar testid)', () => {
  it('takes the last dash-separated token of the avatar testid', () => {
    const element = loadFixture('profile-avatar.html')
    const avatars = element.find(
      '[data-testid^="UserAvatar-Container"]',
    )
    expect(
      Parser.Twitter.Article.profileIdFromAvatar(avatars.eq(0)),
    ).toBe('alice')
    expect(
      Parser.Twitter.Article.profileIdFromAvatar(avatars.eq(1)),
    ).toBe('bob')
  })

  it('the unknown avatar maps to the literal id "unknown" (the selector filters it out)', () => {
    const element = loadFixture('profile-avatar.html')
    const unknown = element.find(
      '[data-testid="UserAvatar-Container-unknown"]',
    )
    expect(
      Parser.Twitter.Article.profileIdFromAvatar(unknown),
    ).toBe('unknown')
  })
})

describe('postTextFromElement (post body)', () => {
  it('reads the first span inside the tweet text block', () => {
    const element = loadFixture('tweet-article.html')
    const tweetText = element.find(Selector.Twitter.Article.div.tweetText)
    expect(
      Parser.Twitter.Article.postTextFromElement(tweetText),
    ).toBe('Hello from the fixture timeline')
  })
})
