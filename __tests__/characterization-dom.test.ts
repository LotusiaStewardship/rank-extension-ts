// @vitest-environment jsdom
/**
 * Characterization: the vanilla DOM tables on saved fixtures (DEV-558)
 *
 * The rebuilt content script locates elements with the Selector table and
 * extracts data with the Parser table in entrypoints/twitter.content/dom.ts,
 * using only querySelector/querySelectorAll. These tests load saved DOM
 * fixtures (the shapes X renders today, logged in and logged out), drive the
 * same parser entry points the pipeline uses, and pin what comes out, so a
 * Twitter DOM change or a rebuild-side parser change fails loudly.
 *
 * Pinned sharp edges carried over from the jQuery tables: the avatar testid
 * parse takes the last dash-separated token, so the unknown avatar maps to the
 * literal id "unknown"; the quoted-post parse strips the first character of
 * the matched span whether or not it is an @; a missing href yields null or
 * undefined while an href without a status segment yields an empty string.
 *
 * Reference: entrypoints/twitter.content/dom.ts
 */

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { Selector, Parser } from '@/entrypoints/twitter.content/dom'

const fixturesDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'fixtures',
)

function parseFixture(name: string): Document {
  const html = readFileSync(path.join(fixturesDir, name), 'utf8')
  return new DOMParser().parseFromString(html, 'text/html')
}

function fixtureArticle(name: string): Element {
  return parseFixture(name).querySelector('article') as Element
}

function inlineArticle(html: string): Element {
  const parsed = new DOMParser().parseFromString(html, 'text/html')
  return parsed.querySelector('article') as Element
}

describe('Selector table (complete selector strings)', () => {
  it('finds the logged-in fixtures with the Article selectors', () => {
    const document = parseFixture('tweet-article.html')
    expect(document.querySelectorAll(Selector.Twitter.Article.cell)).toHaveLength(1)
    expect(document.querySelectorAll(Selector.Twitter.Article.tweet)).toHaveLength(1)
    expect(document.querySelectorAll(Selector.Twitter.Article.userNameLink)).toHaveLength(2)
    expect(document.querySelectorAll(Selector.Twitter.Article.statusLink)).toHaveLength(2)
    expect(document.querySelectorAll(Selector.Twitter.Article.avatarNamed)).toHaveLength(0)
  })

  it('finds the guest fixture with the Guest selectors', () => {
    const document = parseFixture('guest-article.html')
    const article = document.querySelector(Selector.Twitter.Guest.article)
    expect(article).not.toBeNull()
    expect(article?.querySelectorAll(Selector.Twitter.Guest.statusLink)).toHaveLength(1)
    expect(article?.querySelectorAll(Selector.Twitter.Guest.profileLink)).toHaveLength(2)
    expect(article?.querySelectorAll(Selector.Twitter.Guest.avatar)).toHaveLength(1)
  })
})

describe('Article.profileIdFromArticle (author block)', () => {
  it('reads the handle from the FIRST author link in DOM order', () => {
    const article = fixtureArticle('tweet-article.html')
    // The selector matches the display-name link and the handle link; the
    // first match in DOM order is the display-name link, so the profile id
    // wins over the leading-@ form.
    expect(
      Parser.Twitter.Article.profileIdFromArticle(article),
    ).toBe('alice')
  })

  it('yields undefined when the author block has no link', () => {
    const article = inlineArticle('<article><span>no links</span></article>')
    expect(
      Parser.Twitter.Article.profileIdFromArticle(article),
    ).toBeUndefined()
  })

  it('a deeper href yields the last path segment', () => {
    expect(
      Parser.Twitter.URL.profileIdFromHref('/alice/status/1835316210'),
    ).toBe('1835316210')
    expect(
      Parser.Twitter.URL.profileIdFromHref('/alice'),
    ).toBe('alice')
  })

  it('a missing href yields undefined', () => {
    expect(Parser.Twitter.URL.profileIdFromHref(null)).toBeUndefined()
    expect(Parser.Twitter.URL.profileIdFromHref(undefined)).toBeUndefined()
  })
})

describe('Article.retweetProfileIdFromArticle (ltr attribution link)', () => {
  it('reads the retweeter from the ltr handle link', () => {
    const article = fixtureArticle('tweet-article.html')
    expect(
      Parser.Twitter.Article.retweetProfileIdFromArticle(article),
    ).toBe('alice')
  })
})

describe('Article.postIdFromArticle and URL.postIdFromHref (status link)', () => {
  it('reads the id after the status segment; the LAST status link wins', () => {
    const article = fixtureArticle('tweet-article.html')
    // The permalink and the photo link share the status segment; the last
    // match in DOM order is the canonical read.
    expect(Parser.Twitter.Article.postIdFromArticle(article)).toBe(
      '1835316210',
    )
  })

  it('reads through deeper status paths (photo viewer)', () => {
    expect(
      Parser.Twitter.URL.postIdFromHref('/alice/status/1835316210/photo/1'),
    ).toBe('1835316210')
  })

  it('returns null for a missing href', () => {
    const article = inlineArticle('<article><span>no link</span></article>')
    expect(Parser.Twitter.Article.postIdFromArticle(article)).toBeNull()
    expect(Parser.Twitter.URL.postIdFromHref(null)).toBeNull()
  })

  it('returns an empty string when an href exists but carries no status segment', () => {
    expect(Parser.Twitter.URL.postIdFromHref('/alice')).toBe('')
  })
})

describe('Article.quoteProfileIdFromArticle (quoted post)', () => {
  it('strips the first character of the span containing the @', () => {
    const article = fixtureArticle('tweet-article-quote.html')
    expect(
      Parser.Twitter.Article.quoteProfileIdFromArticle(article),
    ).toBe('carol')
  })

  it('a quote block with no @ span matches nothing and the result is empty', () => {
    const article = inlineArticle(
      '<article><div role="link" tabindex="0"><div data-testid="User-Name"><span>carol</span></div></div></article>',
    )
    expect(
      Parser.Twitter.Article.quoteProfileIdFromArticle(article),
    ).toBe('')
  })
})

describe('Article.postTextFromArticle (post body)', () => {
  it('reads the first span inside the post body block', () => {
    const article = fixtureArticle('tweet-article.html')
    expect(
      Parser.Twitter.Article.postTextFromArticle(article),
    ).toBe('Hello from the fixture timeline')
  })
})

describe('Article.profileIdFromAvatar (avatar testid)', () => {
  it('takes the last dash-separated token of the avatar testid', () => {
    const document = parseFixture('profile-avatar.html')
    const avatars = document.querySelectorAll(
      Selector.Twitter.Article.avatarContainer,
    )
    expect(avatars).toHaveLength(3)
    expect(
      Parser.Twitter.Article.profileIdFromAvatar(avatars[0] as Element),
    ).toBe('alice')
    expect(
      Parser.Twitter.Article.profileIdFromAvatar(avatars[1] as Element),
    ).toBe('bob')
  })

  it('the unknown avatar maps to the literal id "unknown" (the named filter excludes it)', () => {
    const document = parseFixture('profile-avatar.html')
    const unknown = document.querySelector(
      Selector.Twitter.Article.avatarContainerUnknown,
    ) as Element
    expect(
      Parser.Twitter.Article.profileIdFromAvatar(unknown),
    ).toBe('unknown')
    expect(
      document.querySelectorAll(Selector.Twitter.Article.avatarNamed),
    ).toHaveLength(2)
  })
})

describe('Guest.postRefFromArticle (server-rendered status link)', () => {
  it('parses handle and post id from the guest fixture status link', () => {
    const article = fixtureArticle('guest-article.html')
    expect(Parser.Twitter.Guest.postRefFromArticle(article)).toEqual({
      profileId: 'bob',
      postId: '1835316211',
    })
  })

  it('an article without a status link yields null', () => {
    const article = inlineArticle('<article><span>not a post</span></article>')
    expect(Parser.Twitter.Guest.postRefFromArticle(article)).toBeNull()
  })

  it('a status href with no handle or no id yields null', () => {
    expect(Parser.Twitter.URL.statusRefFromHref('/status/1835316211')).toBeNull()
    expect(Parser.Twitter.URL.statusRefFromHref('/bob/status/')).toBeNull()
    expect(Parser.Twitter.URL.statusRefFromHref(null)).toBeNull()
  })
})

describe('Guest.profileIdFromArticle (plain profile link)', () => {
  it('reads the handle from the first non-status link, whatever the link order', () => {
    const article = inlineArticle(
      '<article><a href="/bob/status/1835316211"><time>Dec 11</time></a><a href="/bob"><span>@bob</span></a></article>',
    )
    expect(Parser.Twitter.Guest.profileIdFromArticle(article)).toBe('bob')
  })

  it('yields undefined when the article has no profile link', () => {
    const article = inlineArticle('<article><span>no links</span></article>')
    expect(Parser.Twitter.Guest.profileIdFromArticle(article)).toBeUndefined()
  })
})
