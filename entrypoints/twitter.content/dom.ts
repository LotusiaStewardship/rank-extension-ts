/**
 * Copyright 2025 The Lotusia Stewardship
 * Github: https://github.com/LotusiaStewardship
 * License: MIT
 */

/**
 * The vanilla DOM tables for the X curation surface (DEV-558).
 *
 * `Selector` holds complete selector strings, ready for `querySelector` and
 * `querySelectorAll`; there is no jQuery anywhere downstream of this file, so
 * the table must not carry jQuery-only pseudo classes (`:contains`) either.
 * `Parser` turns elements and hrefs into profile and post identities. Both are
 * pinned on saved DOM fixtures in `__tests__/characterization-dom.test.ts`; a
 * change to a pinned result is a reviewed compatibility event.
 *
 * Two DOM families live side by side:
 *
 * - `Selector.Twitter.Container` / `Selector.Twitter.Article` describe the
 *   logged-in application (the React app behind `div#react-root`, `data-testid`
 *   attributes everywhere).
 * - `Selector.Twitter.Guest` describes the server-rendered logged-out pages
 *   (DEV-402): real `article` elements with no `data-testid` at all, a status
 *   link shaped `a[href="/handle/status/id"]`, a plain profile link, and a
 *   `div.x-avatar` wrapper. Guest selectors are isolated here on purpose, so
 *   re-pointing after live-DOM drift is a one-file edit.
 */

/** DOM selector tables for the curation surface */
export namespace Selector {
  /** All selectors for the X platform */
  export namespace Twitter {
    /** Containers of the logged-in application where article elements are found */
    export namespace Container {
      /** The application root element the logged-in app renders into */
      export const root = 'div#react-root'
      /** The main content column (timeline, thread, profile pages) */
      export const primaryColumn = 'div[data-testid="primaryColumn"]'
      /** The sidebar column */
      export const sidebarColumn = 'div[data-testid="sidebarColumn"]'
    }
    /** Selectors for the logged-in post (tweet article) DOM */
    export namespace Article {
      /** The outermost wrapper of one timeline post */
      export const cell = 'div[data-testid="cellInnerDiv"]'
      /** The post article itself */
      export const tweet = 'article[data-testid="tweet"]'
      /** The ad placement tracking wrapper; its presence marks a promoted post */
      export const adTracking = 'div[data-testid="placementTracking"]'
      /** The author block carrying the display name and handle links */
      export const userNameBlock = 'div[data-testid="User-Name"]'
      /** Author links inside the block; the FIRST match in DOM order is the display-name link */
      export const userNameLink = `div[data-testid="User-Name"] a[href]`
      /** The handle link of a retweet attribution line (the first ltr link in the article) */
      export const retweetHandleLink = 'a[role="link"][dir="ltr"][href]'
      /** Any link into a post permalink */
      export const statusLink = 'a[href*="/status/"]'
      /** The timestamp inside the focused post's describedby link (never blurred) */
      export const focusedStatusTime = 'a[href*="/status/"][aria-describedby] > time'
      /** The post body block */
      export const tweetText = 'div[data-testid="tweetText"]'
      /** The quoted-post container (an interactive link-like div) */
      export const quoteContainer = 'div[role="link"][tabindex]'
      /** The author block inside a quoted-post container */
      export const quoteUserName = `div[role="link"][tabindex] div[data-testid="User-Name"]`
      /** Named avatar containers; the profile handle is the last dash-separated testid token */
      export const avatarContainer = 'div[data-testid^="UserAvatar-Container-"]'
      /** The avatar container that carries no handle */
      export const avatarContainerUnknown = 'div[data-testid="UserAvatar-Container-unknown"]'
      /** Named avatar containers only (the unknown avatar filtered out) */
      export const avatarNamed = `div[data-testid^="UserAvatar-Container-"]:not([data-testid="UserAvatar-Container-unknown"])`
      /** The action row under a post (reply, repost, like, bookmark, and our controls) */
      export const actionRow = 'div[role="group"]'
      /** X's own like button inside the action row */
      export const likeButton = 'button[data-testid="like"]'
      /** The like button after a like has been cast on it */
      export const unlikeButton = 'button[data-testid="unlike"]'
    }
    /** Selectors for the server-rendered logged-out (guest) DOM, DEV-402 */
    export namespace Guest {
      /** A guest post article */
      export const article = 'article'
      /** The permalink link that names the post */
      export const statusLink = 'a[href*="/status/"]'
      /** The plain profile link; the first link that is not a status link */
      export const profileLink = 'a[href]:not([href*="/status/"])'
      /** The avatar wrapper */
      export const avatar = 'div.x-avatar'
    }
  }
}

/** DOM parser tables for the curation surface */
export namespace Parser {
  /** Parser methods for the X platform */
  export namespace Twitter {
    /** Parser methods for X URL and href text */
    export namespace URL {
      /**
       * Read the profile handle from an href's last path segment, the way the
       * logged-in display-name link carried it. A deeper href yields its last
       * segment; a missing href yields undefined.
       */
      export const profileIdFromHref = (
        href: string | null | undefined,
      ): string | undefined => href?.split('/').pop()
      /**
       * Read the post id that follows a `status` path segment. A missing href
       * yields null; an href with no status segment yields an empty string.
       */
      export const postIdFromHref = (
        href: string | null | undefined,
      ): string | null => {
        if (href === null || href === undefined) {
          return null
        }
        const segments = href.split('/')
        const statusIndex = segments.findIndex(
          segment => segment === 'status',
        )
        return segments[statusIndex + 1] ?? null
      }
      /**
       * Parse a `/handle/status/id` href into its two identities, or null when
       * either is missing. This is the guest status-link shape (DEV-402).
       */
      export const statusRefFromHref = (
        href: string | null | undefined,
      ): { profileId: string; postId: string } | null => {
        if (href === null || href === undefined) {
          return null
        }
        const segments = href.split('/')
        const statusIndex = segments.findIndex(
          segment => segment === 'status',
        )
        const profileId = statusIndex > 0 ? segments[statusIndex - 1] : undefined
        const postId = segments[statusIndex + 1]
        if (!profileId || !postId) {
          return null
        }
        return { profileId, postId }
      }
    }
    /** Parser methods for logged-in tweet article DOM */
    export namespace Article {
      /**
       * The author handle from the article's author block. The selector's
       * first match in DOM order is the display-name link.
       */
      export const profileIdFromArticle = (article: Element): string | undefined =>
        URL.profileIdFromHref(
          article.querySelector(Selector.Twitter.Article.userNameLink)?.getAttribute('href'),
        )
      /**
       * The post id from the article's LAST status link; photo and quote links
       * share the permalink prefix, so the last match is the canonical one.
       */
      export const postIdFromArticle = (article: Element): string | null =>
        URL.postIdFromHref(
          lastElement(
            article.querySelectorAll(Selector.Twitter.Article.statusLink),
          )?.getAttribute('href'),
        )
      /** The retweeter handle from the article's ltr attribution link */
      export const retweetProfileIdFromArticle = (
        article: Element,
      ): string | undefined =>
        URL.profileIdFromHref(
          article.querySelector(Selector.Twitter.Article.retweetHandleLink)?.getAttribute('href'),
        )
      /**
       * The quoted-post handle, read from the first span inside the quoted
       * author block whose text contains an at sign, stripped of that first
       * character (it may not be the at sign itself). No matching span yields
       * an empty string.
       */
      export const quoteProfileIdFromArticle = (article: Element): string => {
        const quoteUserNameBlock = article.querySelector(
          Selector.Twitter.Article.quoteUserName,
        )
        const spans = quoteUserNameBlock?.querySelectorAll('span') ?? []
        for (const span of spans) {
          const text = span.textContent ?? ''
          if (text.includes('@')) {
            return text.slice(1)
          }
        }
        return ''
      }
      /** The post body text from the first span of the post body block */
      export const postTextFromArticle = (article: Element): string =>
        article.querySelector(
          `${Selector.Twitter.Article.tweetText} span`,
        )?.textContent ?? ''
      /**
       * The profile handle from an avatar container's testid, which is the
       * last dash-separated token; the unknown avatar therefore maps to the
       * literal id "unknown".
       */
      export const profileIdFromAvatar = (
        avatar: Element,
      ): string | undefined =>
        avatar.getAttribute('data-testid')?.split('-').pop()
    }
    /** Parser methods for server-rendered logged-out (guest) article DOM */
    export namespace Guest {
      /**
       * The post identities from the article's status link, or null when the
       * article carries no parseable status link.
       */
      export const postRefFromArticle = (
        article: Element,
      ): { profileId: string; postId: string } | null =>
        URL.statusRefFromHref(
          article.querySelector(Selector.Twitter.Guest.statusLink)?.getAttribute('href'),
        )
      /** The author handle from the article's plain profile link */
      export const profileIdFromArticle = (article: Element): string | undefined =>
        URL.profileIdFromHref(
          article.querySelector(Selector.Twitter.Guest.profileLink)?.getAttribute('href'),
        )
    }
  }
}

/** The last element of a NodeList, or undefined when the list is empty */
function lastElement(elements: NodeListOf<Element>): Element | undefined {
  return elements.length > 0 ? elements[elements.length - 1] : undefined
}
