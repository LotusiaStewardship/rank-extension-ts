/**
 * Copyright 2025 The Lotusia Stewardship
 * Github: https://github.com/LotusiaStewardship
 * License: MIT
 */
import { createApp, reactive } from 'vue'
import type { App } from 'vue'
import { overlayTeleportTarget } from '@lotusia/ui'
import type { VoteDirection } from '@lotusia/ui'
import {
  createShadowRootUi,
  type ShadowRootContentScriptUi,
} from 'wxt/utils/content-script-ui/shadow-root'
import type {
  TransactionOutputRANK,
  ScriptChunkSentimentUTF8,
} from 'xpi-ts/lib/lokad'
import { Parser, Selector } from './dom'
import {
  CACHE_POST_ENTRY_EXPIRE_TIME,
  HOW_VOTING_URL,
  HIDDEN_POST_CARD_HOST_TAG,
  ISLAND_HOST_SELECTOR,
  OVERLAY_HOST_TAG,
  RANK_STRIP_HOST_TAG,
  STRIP_ANCHOR_MARKER_ATTRIBUTE,
} from './constants'
import type { PostMeta, ProfileMeta } from '@/entrypoints/background/stores'
import { instanceStore } from '@/entrypoints/background/stores'
import { walletMessaging } from '@/entrypoints/background/messaging'
import type { WalletBalance } from '@/entrypoints/background/stores/wallet'
import { walletStore } from '@/entrypoints/background/stores/wallet'
import { migrationStore } from '@/entrypoints/background/stores/migration'
import { settingsStore } from '@/entrypoints/background/stores/settings'
import {
  VOTE_LEDGER_STORAGE_KEY,
  voteLedgerStore,
} from '@/entrypoints/background/stores/vote-ledger'
import type { VoteLedgerEntry } from '@/entrypoints/background/stores/vote-ledger'
import { DEFAULT_RANK_THRESHOLD, DEFAULT_RANK_API } from '@/utils/constants'
import {
  AVATAR_BADGE_ATTRIBUTE,
  HOST_THEME_ATTRIBUTE,
  avatarBadgeLabel,
  avatarBadgeStateForProfile,
} from '@/utils/avatar-badge'
import { isSha256, toSatoshiUnits } from '@/utils/functions'
import {
  applyThemeClassesToHost,
  castFailureReason,
  countsFromRanking,
  excerptFromText,
  stripAnchorForArticle,
  stripStateFromInputs,
  voteDirectionForStrip,
  xThemeFromBackgroundColor,
} from './strip'
import type { StripFailure, StripState } from './strip'
import {
  hidePostElement,
  isPostHidden,
  releaseStripAnchor,
  unhidePostElement,
} from './hidden-post'
import BlurredPostOverlay from './BlurredPostOverlay.vue'
import HiddenPostCard from './HiddenPostCard.vue'
import RankStrip from './RankStrip.vue'
import './shadow.css'
import hostEffectsCss from './host-effects.css?inline'
/**
 *  Types
 */
/** One shadow-root Vue island: the blurred-post overlay, the rank strip, or the hidden-post card */
type OverlayUi = ShadowRootContentScriptUi<App>
/**
 * The reactive state object passed to one rank strip island. The rendered
 * `state` is derived (`refreshStripIsland`) and never written directly.
 */
type StripIslandState = {
  postId: string
  profileId: string
  /** The post's first words, recorded with the own-vote ledger entry */
  excerpt: string
  /** The configured vote amount, in satoshis; the strip's price reads it */
  voteAmountSats: string
  /** Destination of the strip's How voting works link */
  howHref: string
  /** Destination that opens the extension's own workspace */
  openHref: string
  /** True while a cast is in flight for this post */
  casting: boolean
  /** The last failed cast, kept until a retry or a successful cast */
  failure: StripFailure | null
  /** The persisted per-post vote metadata last seen for this post; the reveal's fallback behind the ledger */
  postMeta: PostMeta | null
  /** The derived strip state */
  state: StripState
  onVote: (direction: VoteDirection) => void
  onRetry: () => void
}
/** Which DOM family the page speaks */
type SurfaceMode = 'app' | 'guest'
/** Which element a blurred-post overlay is anchored to */
type OverlayMode = 'cell' | 'article'
/** */
type CachedPost = {
  profileId: string
  ranking: bigint
  /** The post's tally, for the revealed strip signal */
  counts: ReturnType<typeof countsFromRanking>
  postMeta: PostMeta | null
  profileMeta: ProfileMeta | null
  cachedAt: number // time inserted into cache
}
/** */
type CachedProfile = {
  ranking: bigint
  /** Ratio of positive votes to negative votes */
  voteRatio: number | 'neutral'
  cachedAt: number // time inserted into cache
}
/** */
type CachedPostMap = Map<string, CachedPost> // string is postId
/** */
type CachedProfileMap = Map<string, CachedProfile> // string is profileId
/** Profile ranking returned from RANK backend API */
type IndexedProfileRanking = {
  platform: string
  profileId: string
  ranking: string
  satsPositive: string
  satsNegative: string
  votesPositive: number
  votesNegative: number
  profileMeta: ProfileMeta | null
}
/** Post ranking returned from RANK backend API */
type IndexedPostRanking = IndexedProfileRanking & {
  profile: IndexedProfileRanking
  postId: string
  postMeta: PostMeta | null
}
/** */
type RankAPIResult = IndexedProfileRanking | IndexedPostRanking
/** */
type RankAPIErrorResult = {
  error: string
  params: Partial<IndexedProfileRanking>
}
type StateKey = 'postIdBusy' | 'postUpdateTimeout' | 'postUpdateInterval'
/** Complete neutral fallback for when the RANK API cannot be reached at all */
const DEFAULT_RANKING: IndexedProfileRanking = {
  platform: 'twitter',
  profileId: '',
  ranking: '0',
  satsPositive: '0',
  satsNegative: '0',
  votesPositive: 0,
  votesNegative: 0,
  profileMeta: null,
}
/** Id of the `<style>` element carrying the host-page effects stylesheet in `document.head` */
const HOST_EFFECTS_STYLE_ID = 'lotusia-rank-host-effects'
/** Bounded wait for a page root before the content script gives up attaching */
const ATTACH_TIMEOUT_MS = 15_000
/** Uppercased tag names of this entrypoint's own shadow-root island hosts */
const ISLAND_TAGS = new Set([
  OVERLAY_HOST_TAG.toUpperCase(),
  RANK_STRIP_HOST_TAG.toUpperCase(),
  HIDDEN_POST_CARD_HOST_TAG.toUpperCase(),
])
/**
 * Wait for the first of `selectors` to appear in the document, bounded by `timeoutMs`.
 *
 * The content script runs at `document_end`, which guarantees the DOM has finished parsing but
 * not that a page's root element exists yet: on a live timeline `div#react-root` has been
 * observed to return an empty set at parse end, and an unguarded observer then calls
 * `MutationObserver.observe(undefined, ...)`, which crashes the entire content script (DEV-400).
 * Returns the winning selector with its element, or `null` when the timeout expires, so the
 * caller can bail out with a diagnosable error instead.
 */
function waitForFirstSelector(
  selectors: string[],
  timeoutMs = ATTACH_TIMEOUT_MS,
): Promise<{ selector: string; element: Element } | null> {
  return new Promise(resolve => {
    const scan = (): { selector: string; element: Element } | null => {
      for (const selector of selectors) {
        const existing = document.querySelector(selector)
        if (existing) {
          return { selector, element: existing }
        }
      }
      return null
    }
    const existing = scan()
    if (existing) {
      resolve(existing)
      return
    }
    const observer = new MutationObserver(() => {
      const match = scan()
      if (match) {
        observer.disconnect()
        clearTimeout(timer)
        resolve(match)
      }
    })
    observer.observe(document.documentElement, { childList: true, subtree: true })
    const timer = setTimeout(() => {
      observer.disconnect()
      resolve(null)
    }, timeoutMs)
  })
}
/** Browser runs this when the configured `runAt` stage is reached */
export default defineContentScript({
  matches: ['https://*.x.com/*', 'https://x.com/*'],
  world: 'ISOLATED',
  // `ui` keeps every stylesheet this entrypoint imports out of the manifest: WXT compiles them
  // into the content script's CSS bundle, and `createShadowRootUi` injects that bundle into each
  // island's shadow root instead of the host document (Shadow Overlay context, ADR-006)
  cssInjectionMode: 'ui',
  // https://developer.chrome.com/docs/extensions/reference/api/extensionTypes#type-RunAt
  runAt: 'document_end',
  async main(ctx) {
    /**
     *  Constants
     */
    const SELECTOR = Selector.Twitter
    const SETTINGS = {
      voteAmount: await settingsStore.getVoteAmountSatoshis(),
      autoBlurPosts: await settingsStore.getAutoBlurPosts(),
      autoHideProfiles: await settingsStore.getAutoHideProfiles(),
      autoHideThreshold: await settingsStore.getAutoHideThresholdSatoshis(),
      autoHidePositiveVoteToggle:
        await settingsStore.getAutoHidePositiveVoteToggle(),
      autoHidePositiveVoteThreshold:
        await settingsStore.getAutoHideUpvoteThresholdPercentage(),
      autoHideIfDownvoted: await settingsStore.getAutoHideIfDownvoted(),
    }
    let SCRIPT_PAYLOAD = (await walletStore.getScriptPayload()) as string
    console.log('[rank] our wallet ID for API requests:', SCRIPT_PAYLOAD)
    /**
     * Whether the v1-to-v2 migration marker has landed. Votes gate on the
     * same condition as the popup: an initialized wallet and the marker
     * (DEV-670); a v1 upgrade stays locked until Continue writes it.
     */
    let MIGRATION_COMPLETED = await migrationStore.getCompleted()
    /** The wallet's spendable balance, in satoshis, as last reported */
    let BALANCE_SPENDABLE = (
      (await walletStore.balanceStorageItem.getValue()) as WalletBalance
    ).spendable
    /**
     * The own-vote ledger snapshot, loaded once here and kept fresh by the
     * ledger watcher below (DEV-659). The strip's reveal derives from it
     * synchronously, so a fresh page renders a prior vote revealed without
     * waiting for the backend to re-index, and a successful cast reveals
     * the moment the background appends the vote.
     */
    let LEDGER_ENTRIES: VoteLedgerEntry[] = await voteLedgerStore.getEntries()
    /** */
    const POST_CACHE: CachedPostMap = new Map()
    /** */
    const PROFILE_CACHE: CachedProfileMap = new Map()
    /** Post ids with a rank fetch already in flight, so sweeps and ticks do not stampede */
    const PENDING_POSTS = new Set<string>()
    /** */
    const STATE: Map<StateKey, NodeJS.Timeout | string | null> = new Map()
    /** Overlay widgets mounted per blurred post, keyed by the blurred post's element */
    const OVERLAY_UIS = new WeakMap<HTMLElement, OverlayUi>()
    /**
     * Hidden-post cards mounted per auto-hidden post, keyed by the hidden
     * post's target element (DEV-662).
     */
    const HIDDEN_CARD_UIS = new WeakMap<HTMLElement, OverlayUi>()
    /**
     * Post ids the reader showed from the hidden-post card, held for this page
     * view only (in memory, never storage): their reveal outranks the auto-hide
     * settings, so a later pass does not re-hide a post the reader asked to
     * see. A refresh or navigation resets it.
     */
    const REVEALED_HIDDEN_POSTS = new Set<string>()
    /**
     * Rank strip islands, keyed by their shadow host element. The wallet
     * and balance watchers recompute every registered island, so a wallet
     * arriving or a balance crossing the vote amount re-renders each strip
     * in place.
     */
    const ACTIVE_STRIPS = new Map<HTMLElement, StripIslandState>()
    /**
     * Shadow hosts whose island tokens pair to X's rendered theme: the
     * rank strips and the blurred-post overlays. The hidden-post card
     * stays off this set; its pairing is DEV-662's scope.
     */
    const THEMED_HOSTS = new Set<HTMLElement>()
    /**
     * X's rendered theme, applied as the token contract's class on every
     * island shadow host. Read from what X renders (the page body's
     * background color), never from `prefers-color-scheme`, so the islands
     * match X's own light, dim, and lights out settings.
     */
    let X_THEME: 'light' | 'dark' = xThemeFromBackgroundColor(
      getComputedStyle(document.body).backgroundColor,
    )
    /**
     * Disposers for every shadow-root island host this script injected, keyed by the host
     * element. Running one unmounts the island's Vue app and removes it; the removal pass of
     * the mutation observer calls these so a post X deletes takes its islands with it.
     */
    const ISLAND_CLEANUPS = new Map<HTMLElement, () => void>()
    /**
     *  Which surface this page speaks. Assigned at attach time: `app` when the logged-in
     *  React root appears, `guest` when only server-rendered post articles do (DEV-402).
     */
    let mode: SurfaceMode = 'app'
    /**
     *  Root the mutation observer watches. The app root element in `app` mode; `document.body`
     *  in `guest` mode, where the server-rendered page has no application root at all.
     */
    let DOCUMENT_ROOT: Element = document.body
    /**
     *  Host-page effects
     */
    // The host-effects stylesheet styles x.com's own DOM (post hiding, post blur, avatar
    // reputation badges), so it cannot live inside an island's shadow root: it is injected
    // into `document.head` as plain CSS instead. The id guard keeps a re-entered content
    // script from adding a second copy.
    if (!document.getElementById(HOST_EFFECTS_STYLE_ID)) {
      const hostEffectsStyle = document.createElement('style')
      hostEffectsStyle.id = HOST_EFFECTS_STYLE_ID
      hostEffectsStyle.textContent = hostEffectsCss
      document.head.append(hostEffectsStyle)
    }
    /**
     *  Timers
     */
    /** Timeout to react to document scroll and clear/set post update interval */
    STATE.set('postUpdateTimeout', null)
    /** Interval to update cached post/profile rankings */
    STATE.set(
      'postUpdateInterval',
      setInterval(updateCachedPosts, CACHE_POST_ENTRY_EXPIRE_TIME),
    )
    /**
     *  Storage watchers
     */
    walletStore.scriptPayloadStorageItem.watch(async scriptPayload => {
      SCRIPT_PAYLOAD = scriptPayload as string
      // a wallet arriving or leaving changes every strip's locked state
      refreshAllStrips()
    })
    walletStore.balanceStorageItem.watch(async balance => {
      BALANCE_SPENDABLE = (balance as WalletBalance).spendable
      // a balance crossing the vote amount changes the insufficient state
      refreshAllStrips()
    })
    migrationStore.completedStorageItem.watch(async completed => {
      MIGRATION_COMPLETED = completed === true
      // the marker landing unlocks every strip; its absence keeps them gated
      refreshAllStrips()
    })
    settingsStore.voteAmountStorageItem.watch(async setting => {
      if (!setting) return
      SETTINGS.voteAmount = toSatoshiUnits(setting.value).toString()
      // the vote amount is the strip's visible price and its insufficiency gate
      refreshAllStrips()
    })
    settingsStore.autoBlurPostsStorageItem.watch(async setting => {
      if (!setting) return
      SETTINGS.autoBlurPosts = setting.value === 'true'
    })
    settingsStore.autoHideProfilesStorageItem.watch(async setting => {
      if (!setting) return
      SETTINGS.autoHideProfiles = setting.value === 'true'
    })
    settingsStore.autoHideThresholdStorageItem.watch(async setting => {
      if (!setting) return
      SETTINGS.autoHideThreshold = toSatoshiUnits(setting.value).toString()
    })
    settingsStore.autoHidePositiveVoteToggleStorageItem.watch(async setting => {
      if (!setting) return
      SETTINGS.autoHidePositiveVoteToggle = setting.value === 'true'
    })
    settingsStore.autoHidePositiveVoteThresholdStorageItem.watch(
      async setting => {
        if (!setting) return
        SETTINGS.autoHidePositiveVoteThreshold = parseInt(setting.value)
      },
    )
    settingsStore.autoHideIfDownvotedStorageItem.watch(async setting => {
      if (!setting) return
      SETTINGS.autoHideIfDownvoted = setting.value === 'true'
    })
    // The own-vote ledger is the reveal source for the avatar badge (DEV-629,
    // DEV-635) and for the strip (DEV-659): the background appends it the
    // instant a cast succeeds, before the rank API re-indexes. One watcher
    // serves both consumers: take the fresh ledger, recompute every live
    // strip island (the casting island carries its reveal from here on, and
    // a first vote reveals the moment the append lands), then re-derive
    // every badge on screen.
    storage.watch(VOTE_LEDGER_STORAGE_KEY, newValue => {
      LEDGER_ENTRIES = (newValue as VoteLedgerEntry[] | undefined) ?? []
      refreshAllStrips()
      if (mode !== 'app') {
        return
      }
      void processAvatarElements(
        Array.from(
          DOCUMENT_ROOT.querySelectorAll(SELECTOR.Article.avatarNamed),
        ).filter(
          avatar => avatar instanceof HTMLElement,
        ) as HTMLElement[],
      )
    })
    /**
     *  Event Registrations
     */
    // callback for handling URL changes
    ctx.addEventListener(window, 'wxt:locationchange', async () => {
      // trigger onInvalidated handler if context is invalid
      if (ctx.isInvalid) {
        ctx.notifyInvalidated()
      }
    })
    document.addEventListener('scroll', () => {
      // interrupt auto post updating immediately on scroll
      clearInterval(STATE.get('postUpdateInterval') as NodeJS.Timeout)
      clearTimeout(STATE.get('postUpdateTimeout') as NodeJS.Timeout)
      // Set new scroll timeout
      STATE.set(
        'postUpdateTimeout',
        setTimeout(() => {
          // clean out cached posts that don't exist in the DOM
          for (const [postId] of POST_CACHE) {
            const live =
              DOCUMENT_ROOT.querySelector(`a[href*="/status/${postId}"]`) !==
              null
            if (!live && !window.location.pathname.includes(postId)) {
              POST_CACHE.delete(postId)
            }
          }
          // Re-enable postCache update interval
          STATE.set(
            'postUpdateInterval',
            setInterval(updateCachedPosts, CACHE_POST_ENTRY_EXPIRE_TIME),
          )
        }, 500),
      )
    })
    /**
     *
     *  Runtime Activation
     *
     */
    // The page speaks one of two DOM families. The logged-in app renders into
    // `div#react-root`; a logged-out (guest) page is server-rendered and only
    // carries post articles. Wait bounded for either, then branch on which
    // appeared (DEV-402). The selectors are named in the error so a stale
    // selector is diagnosable.
    const attachRoot = await waitForFirstSelector([
      SELECTOR.Container.root,
      SELECTOR.Guest.article,
    ])
    if (!attachRoot) {
      console.error(
        `[rank] neither the app root (${SELECTOR.Container.root}) nor a guest post article (${SELECTOR.Guest.article}) appeared; the content script cannot attach to this page`,
      )
      return
    }
    mode =
      attachRoot.selector === SELECTOR.Container.root ? 'app' : 'guest'
    DOCUMENT_ROOT = mode === 'app' ? attachRoot.element : document.body
    console.log(`[rank] attached (${mode})`)
    // Watch X's own theme signal. X applies its display setting (light,
    // dim, lights out) to the page body's background color, so attribute
    // changes on the root and body elements are when the rendered theme
    // can change. Every strip shadow host re-classes on a change.
    const themeObserver = new MutationObserver(refreshTheme)
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['style', 'class', 'data-theme'],
    })
    themeObserver.observe(document.body, {
      attributes: true,
      attributeFilter: ['style', 'class', 'data-theme'],
    })
    // Land the initial rendered theme on the document element before the
    // first processing pass, so host-page chrome styled from it (the badge
    // halo) starts on X's own theme rather than waiting for a change.
    refreshTheme()
    // Process every post already in the document BEFORE the observer attaches.
    // This is DEV-402's root cause fix: a server-rendered page carries its posts
    // at parse end, no mutation ever announces them, so an observer-only script
    // never processed logged-out articles. The sweep is synchronous, so nothing
    // can slip in between the sweep and the observe call.
    sweepDocument()
    console.log(`[rank] connecting ${mode} observer`)
    new MutationObserver(handleRootMutations).observe(DOCUMENT_ROOT, {
      childList: true,
      subtree: true,
      attributeFilter: ['data-testid', 'href'],
    })
    /**
     *  Functions
     */
    /**
     * Run one processing pass over everything already in the document.
     *
     * Called once, before the mutation observer attaches; everything after this
     * point arrives through the observer instead.
     */
    function sweepDocument(): void {
      if (mode === 'app') {
        document
          .querySelectorAll(SELECTOR.Article.tweet)
          .forEach(article => void processAppArticle(article))
        void processAvatarElements(
          Array.from(
            document.querySelectorAll(SELECTOR.Article.avatarNamed),
          ).filter(avatar => avatar instanceof HTMLElement) as HTMLElement[],
        )
      } else {
        document.querySelectorAll(SELECTOR.Guest.article).forEach(article => {
          if (Parser.Twitter.Guest.postRefFromArticle(article)) {
            void processGuestArticle(article as HTMLElement)
          }
        })
      }
    }
    /**
     * Handle all mutations to the observed root
     * @param mutations
     */
    function handleRootMutations(mutations: MutationRecord[]): void {
      for (const mutation of mutations) {
        if (mutation.type === 'attributes') {
          handleAttributeChange(mutation.target)
          continue
        }
        mutation.removedNodes.forEach(processRemovedNode)
        mutation.addedNodes.forEach(processAddedNode)
      }
    }
    /**
     * React to one added node: process the post articles it carries, and in
     * `app` mode the avatar containers it carries. Every step is idempotent,
     * so a node seen again costs one parse.
     * @param node
     */
    function processAddedNode(node: Node): void {
      if (!(node instanceof Element)) {
        return
      }
      const tag = node.tagName
      if (
        tag === 'SCRIPT' ||
        tag === 'STYLE' ||
        tag === 'LINK' ||
        tag === 'IMG' ||
        tag === 'SVG' ||
        ISLAND_TAGS.has(tag)
      ) {
        return
      }
      if (mode === 'app') {
        processAppArticles(node)
        const avatars = node.matches(SELECTOR.Article.avatarNamed)
          ? [node]
          : Array.from(node.querySelectorAll(SELECTOR.Article.avatarNamed))
        if (avatars.length > 0) {
          void processAvatarElements(
            avatars.filter(
              avatar => avatar instanceof HTMLElement,
            ) as HTMLElement[],
          )
        }
      } else {
        processGuestArticles(node)
      }
    }
    /**
     * React to one removed node: dispose any of this script's island hosts the
     * removed subtree carried, and drop cached post entries that no longer have
     * a live element (the old RemovedMutator's job).
     * @param node
     */
    function processRemovedNode(node: Node): void {
      if (!(node instanceof Element)) {
        return
      }
      for (const host of node.querySelectorAll(ISLAND_HOST_SELECTOR)) {
        disposeIsland(host as HTMLElement)
      }
      if (node.matches(ISLAND_HOST_SELECTOR)) {
        disposeIsland(node as HTMLElement)
      }
      for (const link of node.querySelectorAll('a[href*="/status/"]')) {
        const ref = Parser.Twitter.URL.statusRefFromHref(
          link.getAttribute('href'),
        )
        if (ref) {
          POST_CACHE.delete(ref.postId)
        }
      }
    }
    /**
     * React to attribute changes: an avatar container whose testid changed is
     * the profile page navigating from one handle to the next, so re-badge it.
     * @param target
     */
    function handleAttributeChange(target: Node): void {
      if (mode !== 'app' || !(target instanceof Element)) {
        return
      }
      if (target.matches(SELECTOR.Article.avatarContainer)) {
        void processAvatarElements(
          target instanceof HTMLElement ? [target] : [],
        )
      }
    }
    /**
     * Process every logged-in post article found under `scope` (which may be
     * one itself).
     * @param scope
     */
    function processAppArticles(scope: Element): void {
      const articles = scope.matches(SELECTOR.Article.tweet)
        ? [scope]
        : Array.from(scope.querySelectorAll(SELECTOR.Article.tweet))
      articles.forEach(article => void processAppArticle(article))
    }
    /**
     * Process one logged-in post article: parse identities, hide promoted
     * posts, mount the rank strip island, then apply the reputation
     * pipeline (hide, then blur) once ranking data is available.
     * @param article
     */
    async function processAppArticle(article: Element): Promise<void> {
      const profileId = Parser.Twitter.Article.profileIdFromArticle(article)
      const postId = Parser.Twitter.Article.postIdFromArticle(article)
      if (!profileId || !postId) {
        return
      }
      const target = (article.closest(SELECTOR.Article.cell) ??
        article) as HTMLElement
      // Always hide ads, unless we're on the post URL
      if (
        target.querySelector(SELECTOR.Article.adTracking) !== null &&
        !window.location.pathname.includes(postId)
      ) {
        console.log(`[rank] hiding post ${profileId}/${postId} (Ad)`)
        target.classList.add('hidden')
        return
      }
      void mountRankStrip(article, profileId, postId)
      await applyReputation(target, profileId, postId)
    }
    /**
     * Process every guest post article found under `scope` (which may be one
     * itself). Guests carry no action rows or testid avatars, so the vote
     * controls and badge legs of the pipeline are app-only (DEV-402 deferral).
     * @param scope
     */
    function processGuestArticles(scope: Element): void {
      const articles = scope.matches(SELECTOR.Guest.article)
        ? [scope]
        : Array.from(scope.querySelectorAll(SELECTOR.Guest.article))
      for (const article of articles) {
        if (Parser.Twitter.Guest.postRefFromArticle(article)) {
          void processGuestArticle(article as HTMLElement)
        }
      }
    }
    /**
     * Process one guest post article: parse identities from the status
     * link, mount the rank strip in its read-only guest state, then apply
     * the same reputation pipeline the app posts get. Guest pages carry no
     * action rows or testid avatars, so the strip anchors to the article
     * itself and the badge leg of the pipeline stays app-only (DEV-402).
     * @param article
     */
    async function processGuestArticle(article: HTMLElement): Promise<void> {
      const ref = Parser.Twitter.Guest.postRefFromArticle(article)
      if (!ref) {
        return
      }
      void mountRankStrip(article, ref.profileId, ref.postId)
      await applyReputation(article, ref.profileId, ref.postId)
    }
    /**
     * Apply the reputation pipeline to a post target: hide first; when the
     * post is not hidden, blur or unblur per the post's ranking.
     * @param target - the element that carries the `hidden`/`blurred` classes
     * @param profileId
     * @param postId
     */
    async function applyReputation(
      target: HTMLElement,
      profileId: string,
      postId: string,
    ): Promise<void> {
      const cached = await ensureCachedPost(profileId, postId)
      if (!cached) {
        return
      }
      // if post is hidden, don't blur it
      if (!processPostHideAction(target, profileId, postId, cached.profileMeta)) {
        processPostBlurAction(target, profileId, postId, cached.ranking)
      }
    }
    /**
     * Mount the post rank strip island for `article`. On the logged-in app
     * the strip anchors to the action row that carries X's own like
     * button and mounts as its next sibling, below the row; on the guest
     * surface (no action row) it anchors to the article itself. The
     * island's initial state comes from `refreshStripIsland`, reading the
     * own-vote ledger first and the persisted per-post metadata as the
     * fallback, with the cached tally, so a fresh page or a remounted
     * island restores the wallet's cast vote and its reveal without
     * waiting for the backend to re-index.
     *
     * A marker attribute on the anchor keeps reprocessing from mounting a
     * second island on it.
     * @param article
     * @param profileId
     * @param postId
     */
    async function mountRankStrip(
      article: Element,
      profileId: string,
      postId: string,
    ): Promise<void> {
      // A hidden post carries no strip (DEV-662): showing the post remounts
      // it with its normal behavior
      const hiddenTarget = resolvePostTarget(article)
      if (hiddenTarget && isPostHidden(hiddenTarget)) {
        return
      }
      const anchor = stripAnchorForArticle(article, mode)
      if (
        !anchor ||
        anchor.hasAttribute(STRIP_ANCHOR_MARKER_ATTRIBUTE)
      ) {
        return
      }
      anchor.setAttribute(STRIP_ANCHOR_MARKER_ATTRIBUTE, '')
      try {
        // per-target voted-state cache: the persisted vote metadata for this post
        const postMeta = await instanceStore.getPostMeta(
          SCRIPT_PAYLOAD,
          'twitter',
          profileId,
          postId,
        )
        const island = reactive<StripIslandState>({
          postId,
          profileId,
          excerpt: excerptFromText(
            Parser.Twitter.Article.postTextFromArticle(article),
          ),
          voteAmountSats: SETTINGS.voteAmount,
          howHref: HOW_VOTING_URL,
          openHref: browser.runtime.getURL('/popup.html'),
          casting: false,
          failure: null,
          postMeta: postMeta ?? null,
          state: { kind: 'rest' },
          onVote: (direction: VoteDirection) => {
            void castVote(direction, island)
          },
          onRetry: () => {
            if (island.failure) {
              void castVote(island.failure.direction, island)
            }
          },
        })
        refreshStripIsland(island)
        const ui = await createShadowRootUi(ctx, {
          name: RANK_STRIP_HOST_TAG,
          position: 'inline',
          anchor,
          // below the action row on the app; the article's last child on
          // guest pages, where no action row exists (DEV-402)
          append: mode === 'app' ? 'after' : 'last',
          isolateEvents: true,
          // Closed root: WXT's default is open, which would let page
          // scripts reach the vote buttons and drive casts synthetically.
          // WXT's own lifecycle uses held references, so closed mode is
          // transparent to everything above this line.
          mode: 'closed',
          onMount(uiContainer, shadow, shadowHost) {
            // the sanctioned portal destination inside this boundary; no subset component needs
            // a portal yet, but the target exists per mount so the destination is defined
            overlayTeleportTarget(shadow)
            shadowHost.setAttribute('data-rank-strip-post-id', postId)
            // the band is a full-width block below the row, not a flex item in it
            shadowHost.style.display = 'block'
            shadowHost.style.width = '100%'
            THEMED_HOSTS.add(shadowHost)
            applyThemeToHost(shadowHost)
            const app = createApp(RankStrip, island)
            app.mount(uiContainer)
            return app
          },
          onRemove(mounted) {
            mounted?.unmount()
          },
        })
        ui.mount()
        ACTIVE_STRIPS.set(ui.shadowHost, island)
        registerIslandCleanup(ui)
        // the mount is async, so the post can have been hidden under it (DEV-662):
        // the strip never renders on a hidden post, and the show path remounts it.
        // The disposer drops the registries and the island itself.
        const mountedTarget = resolvePostTarget(article)
        if (mountedTarget && isPostHidden(mountedTarget)) {
          disposeIsland(ui.shadowHost)
        }
      } catch (e) {
        // fail soft: a post without a strip still gets the reputation pipeline
        console.warn('[rank] failed to mount rank strip for post', postId, e)
        anchor.removeAttribute(STRIP_ANCHOR_MARKER_ATTRIBUTE)
      }
    }
    /**
     * Recompute one island's rendered state from the current snapshot:
     * surface mode, wallet readiness, spendable balance, the user's own
     * vote (the ledger first, the persisted metadata as the fallback), the
     * cast phase, the last failure, and the cached tally. The mapping
     * itself is the pure `stripStateFromInputs`.
     * @param island The island to recompute
     */
    function refreshStripIsland(island: StripIslandState): void {
      const cached = POST_CACHE.get(island.postId)
      island.voteAmountSats = SETTINGS.voteAmount
      island.state = stripStateFromInputs({
        mode,
        walletReady: SCRIPT_PAYLOAD !== '',
        migrationCompleted: MIGRATION_COMPLETED,
        spendableSats: BALANCE_SPENDABLE,
        voteAmountSats: SETTINGS.voteAmount,
        voted: voteDirectionForStrip(
          LEDGER_ENTRIES,
          island.postId,
          island.postMeta,
        ),
        casting: island.casting,
        failure: island.failure,
        counts: cached?.counts ?? null,
      })
    }
    /**
     * Recompute every live strip island. The wallet and balance watchers
     * call this: their changes are global, not per post.
     */
    function refreshAllStrips(): void {
      for (const island of ACTIVE_STRIPS.values()) {
        refreshStripIsland(island)
      }
    }
    /**
     * Apply X's rendered theme to one island shadow host: the token
     * contract's dark palette arrives on `:host(.dark)`, and the `.light`
     * class holds the light palette against the operating system's
     * `prefers-color-scheme`. Both classes together keep the island on X's
     * own rendering, whatever the OS says. The class pair itself is the
     * shared `applyThemeClassesToHost`.
     * @param host The island's shadow host element
     */
    function applyThemeToHost(host: HTMLElement): void {
      applyThemeClassesToHost(host, X_THEME)
    }
    /**
     * Re-read X's rendered theme and, when it changed, re-class every
     * island shadow host, the strips and the blur overlays together. X
     * applies its display setting to the page body's background color, so
     * that color is the one signal to watch. The theme also lands as
     * `data-rank-theme` on the document element, the one hook the
     * document-level host-effects stylesheet has to follow X's rendering
     * with X (the avatar badge's dot halo).
     */
    function refreshTheme(): void {
      const next = xThemeFromBackgroundColor(
        getComputedStyle(document.body).backgroundColor,
      )
      if (next !== document.documentElement.getAttribute(HOST_THEME_ATTRIBUTE)) {
        document.documentElement.setAttribute(HOST_THEME_ATTRIBUTE, next)
      }
      if (next === X_THEME) {
        return
      }
      X_THEME = next
      for (const host of THEMED_HOSTS) {
        applyThemeToHost(host)
      }
    }
    /**
     * Cast an Endorse or Flag vote through the wallet, then update the
     * island's state and the reputation pipeline from the refreshed post
     * data. The transaction carries the paid output plus up to two free
     * neutral outputs drawn from the post cache, exactly as the previous
     * script built them, and now also the post excerpt for the own-vote
     * ledger.
     *
     * A press on the direction already recorded for this post is a no-op:
     * one click casts, and the recorded vote already carries that signal.
     * A failed cast is never silent: the island keeps its prior reveal and
     * the failure notice carries the ruled headline with the node's reason
     * under Details.
     * @param direction
     * @param island
     */
    async function castVote(
      direction: VoteDirection,
      island: StripIslandState,
    ): Promise<void> {
      // A vote action stays closed until the wallet is initialized and the
      // migration marker lands (DEV-670); the locked strip already refuses,
      // this is the handler's own gate.
      if (!SCRIPT_PAYLOAD || !MIGRATION_COMPLETED) {
        return
      }
      // The recorded vote reads the same way the strip derives it (DEV-659):
      // the ledger first, so a second press on the recorded direction stays
      // a no-op even while the backend postMeta is still stale
      const recorded = voteDirectionForStrip(
        LEDGER_ENTRIES,
        island.postId,
        island.postMeta,
      )
      if (recorded === direction) {
        return
      }
      const sentiment: ScriptChunkSentimentUTF8 =
        direction === 'endorse' ? 'positive' : 'negative'
      const { postId, profileId } = island
      // push the paid RANK output to the array
      const ranks: TransactionOutputRANK[] = [
        { sentiment, platform: 'twitter', profileId, postId },
      ]
      // gather two more outputs for the free (neutral) RANK outputs
      const postCacheArray = Array.from(POST_CACHE.entries())
      const neutralPostOutputOne = postCacheArray.pop()
      if (neutralPostOutputOne) {
        ranks.push({
          sentiment: 'neutral',
          platform: 'twitter',
          profileId: neutralPostOutputOne[1].profileId,
          postId: neutralPostOutputOne[0],
        })
      }
      const neutralPostOutputTwo = postCacheArray.pop()
      if (neutralPostOutputTwo) {
        ranks.push({
          sentiment: 'neutral',
          platform: 'twitter',
          profileId: neutralPostOutputTwo[1].profileId,
          postId: neutralPostOutputTwo[0],
        })
      }
      // lock the strip, clear any prior failure, and skip auto-updating
      // this post while the cast runs
      island.casting = true
      island.failure = null
      refreshStripIsland(island)
      STATE.set('postIdBusy', postId)
      try {
        console.log(`[rank] casting ${sentiment} vote for ${profileId}/${postId}`)
        const txidOrError = await walletMessaging.sendMessage(
          'content-script:submitRankVote',
          {
            ranks,
            voteAmountSats: SETTINGS.voteAmount,
            excerpt: island.excerpt,
          },
        )
        if (!isSha256(txidOrError)) {
          throw new Error(txidOrError)
        }
        console.log(
          `[rank] cast ${sentiment} vote for ${profileId}/${postId}`,
          txidOrError,
        )
        // update cached post data from API and save postMeta to storage
        const cached = await updateCachedPost(profileId, postId, true)
        if (cached?.postMeta) {
          island.postMeta = cached.postMeta
        }
        // re-run the reputation pipeline on the post, and refresh the author's badges
        const article = findArticleByPostId(postId)
        const target = article ? resolvePostTarget(article) : null
        if (target && cached) {
          if (
            !processPostHideAction(target, profileId, postId, cached.profileMeta)
          ) {
            processPostBlurAction(target, profileId, postId, cached.ranking)
          }
        }
        if (mode === 'app') {
          void processAvatarElements(
            Array.from(
              DOCUMENT_ROOT.querySelectorAll(
                `div[data-testid="UserAvatar-Container-${profileId}"]`,
              ),
            ).filter(avatar => avatar instanceof HTMLElement) as HTMLElement[],
          )
        }
      } catch (e) {
        console.warn(
          `[rank] failed to cast ${sentiment} vote for ${profileId}/${postId}`,
          e,
        )
        // the prior reveal survives a failed cast; the reason travels to
        // the notice's Details disclosure
        island.failure = { direction, reason: castFailureReason(e) }
      } finally {
        island.casting = false
        refreshStripIsland(island)
        STATE.delete('postIdBusy')
      }
    }
    /**
     * Fetch ranking statistics for `profileId` from API. If `postId` is provided, then
     * ranking statistics for the post will be fetched instead.
     *
     * If both a `profileId` and `postId` are specified, the return data will be for the
     * `postId`, but an object with the `profile` property will also contain up-to-date
     * ranking statistics for the `profileId`.
     * @param profileId
     * @param postId
     * @returns
     */
    async function fetchRankApiData(
      profileId: string,
      postId?: string,
    ): Promise<RankAPIResult> {
      let apiPath = postId
        ? `${DEFAULT_RANK_API}/twitter/${profileId.toLowerCase()}/${postId}`
        : `${DEFAULT_RANK_API}/twitter/${profileId.toLowerCase()}`

      // set the root-level scriptPayload as a query param if available
      // this is done to coincide with changes recently made to the backend API
      if (SCRIPT_PAYLOAD) {
        apiPath += `?scriptPayload=${SCRIPT_PAYLOAD}`
      }

      try {
        const result = await fetch(apiPath)
        const json = (await result.json()) as RankAPIResult | RankAPIErrorResult
        if ('error' in json) {
          throw new Error(json.error)
        }
        return json
      } catch (e) {
        console.error('[rank] fetchRankApiData', e)
        // No ranking data found, so profile/post is a neutral rank
        // Backend API should return this by default; catch just in case
        return DEFAULT_RANKING
      }
    }
    /**
     * Update the cached profile data for the given `profileId`
     * @param profileId - The profile ID to update
     * @param data - Optional profile rank data from a post update, otherwise fetch from API
     * @param saveProfileMeta - Save updated profile metadata when available
     * @returns The updated cached profile data
     */
    async function updateCachedProfile(
      profileId: string,
      data?: IndexedProfileRanking,
      saveProfileMeta?: boolean,
    ): Promise<CachedProfile> {
      // Use provided profile rank data from a post update, otherwise fetch from API
      data ||= await fetchRankApiData(profileId)
      // set up profile cache data
      const ranking = BigInt(data.ranking)
      const profileData: CachedProfile = {
        ranking,
        cachedAt: Date.now(),
        // calculate the positive/negative vote ratio for the profile
        voteRatio:
          ranking === 0n
            ? 'neutral'
            : toMinifiedPercent(data.satsPositive, data.satsNegative),
      }
      PROFILE_CACHE.set(profileId, profileData)
      // save updated metadata if available and specified to do so
      if (data.profileMeta && saveProfileMeta) {
        instanceStore.saveProfileMeta(
          SCRIPT_PAYLOAD,
          'twitter',
          profileId,
          data.profileMeta,
        )
      }
      return profileData
    }
    /**
     * Update the cached post data for the given `postId`, and the author's
     * cached profile with the post response's profile leg.
     * @param profileId - The profile ID the post belongs to
     * @param postId - The post ID to update
     * @param setPostMeta - Save updated post metadata when available
     * @returns The updated cached post, or null when the update failed
     */
    async function updateCachedPost(
      profileId: string,
      postId: string,
      setPostMeta?: true,
    ): Promise<CachedPost | null> {
      try {
        // update cached post entry with API data
        const result = (await fetchRankApiData(
          profileId,
          postId,
        )) as IndexedPostRanking
        POST_CACHE.set(postId, {
          profileId,
          ranking: BigInt(result.ranking),
          counts: countsFromRanking(result),
          postMeta: result.postMeta,
          profileMeta: result.profile.profileMeta,
          cachedAt: Date.now(),
        })
        // update cached profile with data received from API
        await updateCachedProfile(
          profileId,
          result.profile,
          // save updated profile metadata if available and specified to do so
          result.profile.profileMeta !== null &&
            isCachedEntryExpired(PROFILE_CACHE.get(profileId)?.cachedAt),
        )
        // save updated metadata if available and specified to do so
        if (result.postMeta && setPostMeta) {
          instanceStore.setPostMeta(
            SCRIPT_PAYLOAD,
            'twitter',
            profileId,
            postId,
            result.postMeta,
          )
        }
      } catch (e) {
        console.warn('[rank] failed to update cached post', postId, e)
      }
      // return the cached post for additional processing, when one landed
      return POST_CACHE.get(postId) ?? null
    }
    /**
     * Return the cached post for `postId`, fetching it when the cache is
     * stale or missing. Concurrent callers for the same post share one fetch.
     * @param profileId
     * @param postId
     * @returns
     */
    async function ensureCachedPost(
      profileId: string,
      postId: string,
    ): Promise<CachedPost | null> {
      const cached = POST_CACHE.get(postId)
      if (cached && !isCachedEntryExpired(cached.cachedAt)) {
        return cached
      }
      if (PENDING_POSTS.has(postId)) {
        return POST_CACHE.get(postId) ?? null
      }
      PENDING_POSTS.add(postId)
      try {
        return await updateCachedPost(profileId, postId, true)
      } finally {
        PENDING_POSTS.delete(postId)
      }
    }
    /**
     * Check the timestamp of a cached post entry against current time. Returns `true`
     * if post has exceeded the default expiry time or timestamp is undefined, `false` otherwise.
     * @param timestamp
     * @returns
     */
    function isCachedEntryExpired(cachedAt: number | undefined) {
      return cachedAt
        ? Date.now() - cachedAt > CACHE_POST_ENTRY_EXPIRE_TIME
        : true
    }
    /**
     * Update ranking statistics for cached posts and refresh the DOM from the
     * updated cache. This function runs on the `CACHE_POST_ENTRY_EXPIRE_TIME` interval.
     */
    async function updateCachedPosts(): Promise<void> {
      // a theme change that did not touch the root's attributes (a mutated
      // style element, say) is picked up on this tick
      refreshTheme()
      for (const [postId, cached] of POST_CACHE) {
        // skip updating posts that are processing vote handlers
        if (postId === STATE.get('postIdBusy')) {
          continue
        }
        void refreshCachedPost(cached.profileId, postId)
      }
    }
    /**
     * Refetch one cached post and re-apply the reputation pipeline to its live
     * element. Posts that have left the DOM only cost their cache entry.
     * @param profileId
     * @param postId
     */
    async function refreshCachedPost(
      profileId: string,
      postId: string,
    ): Promise<void> {
      try {
        const cached = await updateCachedPost(profileId, postId)
        if (!cached) {
          return
        }
        const article = findArticleByPostId(postId)
        if (!article) {
          return
        }
        const target = resolvePostTarget(article)
        if (!target) {
          return
        }
        if (mode === 'app') {
          void processAvatarElements(
            Array.from(
              DOCUMENT_ROOT.querySelectorAll(
                `div[data-testid="UserAvatar-Container-${profileId}"]`,
              ),
            ).filter(avatar => avatar instanceof HTMLElement) as HTMLElement[],
          )
        }
        // if post is hidden, don't blur it
        if (
          !processPostHideAction(target, profileId, postId, cached.profileMeta)
        ) {
          processPostBlurAction(target, profileId, postId, cached.ranking)
        }
      } catch {
        // skip to next post if we fail here
      }
    }
    /**
     * Find the live post article carrying a status link for `postId`.
     * @param postId
     * @returns
     */
    function findArticleByPostId(postId: string): Element | null {
      return (
        DOCUMENT_ROOT.querySelector(`a[href*="/status/${postId}"]`)
          ?.closest('article') ?? null
      )
    }
    /**
     * Resolve the element that carries the `hidden`/`blurred` classes for a
     * post article: the timeline cell wrapper in `app` mode (the article
     * element resets its own classes on hover), the article itself in `guest`
     * mode, where the article is the top-level post element.
     * @param article
     * @returns
     */
    function resolvePostTarget(article: Element): HTMLElement | null {
      if (mode === 'guest') {
        return article as HTMLElement
      }
      return (article.closest(SELECTOR.Article.cell) ?? null) as HTMLElement | null
    }
    /**
     * Check if the post can be hidden based on conditional factors
     * @param profileId - The profile ID to check
     * @param postId - The post ID to check
     * @returns `true` if the post can be hidden, `false` otherwise
     */
    function isAutoHideAllowed(profileId: string, postId: string): boolean {
      // check if we are viewing a post/thread
      if (window.location.pathname.includes('/status/')) {
        // if we are on the root post page, post can't be hidden
        if (window.location.pathname.includes(postId)) {
          return false
        }
        // get the root post of the thread
        const rootPost = DOCUMENT_ROOT.querySelector(SELECTOR.Article.tweet)
        // if the OP of the thread is the profile we are checking, post can't be hidden;
        // guest pages carry no testid avatars, so the guard simply never fires there
        if (
          rootPost?.querySelector(
            `div[data-testid="UserAvatar-Container-${profileId}"]`,
          )
        ) {
          return false
        }
      }
      // get cached profile data
      const profile = PROFILE_CACHE.get(profileId)
      if (!profile) {
        return false
      }
      // check if profile ranking is above threshold
      const isProfileRankingAboveThreshold =
        profile.ranking >= BigInt(SETTINGS.autoHideThreshold)
      // check if profile vote ratio is above threshold
      const isProfileVoteRatioAboveThreshold =
        profile.voteRatio === 'neutral' ||
        profile.voteRatio >= SETTINGS.autoHidePositiveVoteThreshold
      // refuse to hide post depending on auto-hide config
      if (
        // if ranking is above threshold and auto hide positive vote toggle is disabled
        (isProfileRankingAboveThreshold &&
          !SETTINGS.autoHidePositiveVoteToggle) ||
        // if ranking is above threshold and auto hide positive vote toggle is enabled
        // also check if vote ratio is above threshold
        (isProfileRankingAboveThreshold &&
          SETTINGS.autoHidePositiveVoteToggle &&
          isProfileVoteRatioAboveThreshold)
      ) {
        return false
      }
      // if we make it here, post can be hidden
      return true
    }
    /**
     * Hide or unhide the post target according to the auto-hide settings and
     * the author's cached reputation. Hiding replaces the post's contents
     * with the hidden-post card (DEV-662): the element stays in the DOM, so
     * thread structure survives, and the card's show control restores the
     * contents in place. A show the reader asked for outranks the settings
     * for this page view.
     * @param element - the element that carries the hidden state class
     * @param profileId
     * @param postId
     * @param profileMeta
     * @returns `true` when the post is hidden
     */
    function processPostHideAction(
      element: HTMLElement,
      profileId: string,
      postId: string,
      profileMeta?: ProfileMeta | null,
    ): boolean {
      // the reader showed this post from its card: keep it shown
      if (REVEALED_HIDDEN_POSTS.has(postId)) {
        if (isPostHidden(element)) {
          unhidePost(element, profileId, postId)
        }
        return false
      }
      // if any of the conditions are met, unhide the post
      if (
        // we are on the profile page or a post thread
        window.location.pathname.startsWith(`/${profileId}`) ||
        // auto hide profiles is disabled
        !SETTINGS.autoHideProfiles ||
        // post can't be hidden, given the current context
        !isAutoHideAllowed(profileId, postId) ||
        // don't auto hide if downvoted is enabled and we haven't downvoted this profile
        (SETTINGS.autoHideIfDownvoted &&
          profileMeta?.hasWalletDownvoted !== true)
      ) {
        if (isPostHidden(element) || element.classList.contains('hidden')) {
          unhidePost(element, profileId, postId)
        }
        return false
      }
      // if post is already hidden, don't hide it again
      if (isPostHidden(element)) {
        return true
      }
      // if we make it here, post can be hidden
      console.log(
        `[rank] auto-hiding post ${profileId}/${postId} (profile reputation below threshold)`,
      )
      hidePost(element, profileId, postId)
      return true
    }
    /**
     * Hide the post target in place (DEV-662): the element stays in the
     * thread, the host-effects stylesheet blanks its contents under the
     * hidden state class, and the hidden-post card island renders in their
     * place. The rank strip island, if one mounted, does not survive the
     * hide (Steward ruling, 2026-12-13), so the hidden post carries no vote
     * controls.
     * @param element - the post target
     * @param profileId
     * @param postId
     */
    function hidePost(
      element: HTMLElement,
      profileId: string,
      postId: string,
    ): void {
      hidePostElement(element)
      suppressStrip(element, postId)
      mountHiddenCard(element, postId, profileId)
        .then(ui => {
          HIDDEN_CARD_UIS.set(element, ui)
          registerIslandCleanup(ui)
          // the mount is async, so the post may have changed under it: it can leave the
          // DOM, or it can be shown before the widget lands. Either way the widget is
          // stale and its unmount path (unhidePost) has already run, so drop it here or
          // it stays on screen.
          if (!element.isConnected || !isPostHidden(element)) {
            ui.remove()
            HIDDEN_CARD_UIS.delete(element)
            ISLAND_CLEANUPS.delete(ui.shadowHost)
          }
        })
        .catch(e => {
          // Fail open, the blur overlay's rule: a post blanked with no show control
          // is content the reader cannot reach at all, so a mount failure shows the
          // post rather than hiding it forever. The next pass re-derives the hide.
          console.warn('[rank] failed to mount hidden-post card for post', postId, e)
          unhidePost(element, profileId, postId)
        })
    }
    /**
     * Show a hidden post again (DEV-662): the blanked contents render in
     * place, the card unmounts, and the rank strip island returns with its
     * normal behavior. Called from the card's show control, which records
     * the reveal first, and from the unhide path when the settings no
     * longer hold.
     * @param element - the post target
     * @param profileId
     * @param postId
     */
    function unhidePost(
      element: HTMLElement,
      profileId: string,
      postId: string,
    ): void {
      unhidePostElement(element)
      const ui = HIDDEN_CARD_UIS.get(element)
      if (ui) {
        ui.remove()
        HIDDEN_CARD_UIS.delete(element)
        ISLAND_CLEANUPS.delete(ui.shadowHost)
      }
      restoreStrip(element, profileId, postId)
    }
    /**
     * Take a hidden post's rank strip island down and release its anchor,
     * so the strip neither renders nor remounts while the post stays
     * hidden (DEV-662). The island can still be mounting when this runs;
     * the mount's own post-mount check disposes it in that race.
     * @param element - the post target
     * @param postId
     */
    function suppressStrip(element: HTMLElement, postId: string): void {
      for (const host of element.querySelectorAll(RANK_STRIP_HOST_TAG)) {
        if (
          (host as HTMLElement).getAttribute('data-rank-strip-post-id') ===
          postId
        ) {
          disposeIsland(host as HTMLElement)
        }
      }
      const article = mode === 'guest' ? element : element.querySelector('article')
      if (article) {
        releaseStripAnchor(article, mode)
      }
    }
    /**
     * Bring the rank strip island back for a shown post (DEV-662). The hide
     * released the anchor, so the mount is fresh; the mount re-checks the
     * hidden state itself, and a post without an anchor costs nothing.
     * @param element - the post target
     * @param profileId
     * @param postId
     */
    function restoreStrip(
      element: HTMLElement,
      profileId: string,
      postId: string,
    ): void {
      const article = mode === 'guest' ? element : element.querySelector('article')
      if (article) {
        void mountRankStrip(article, profileId, postId)
      }
    }
    /**
     * Mount the hidden-post card widget for `element` inside its own shadow
     * root (DEV-662), the blurred-post overlay's mount pattern: one shadow
     * host per hidden post, appended as the post target's last child, where
     * the host-effects stylesheet leaves it the only visible content.
     * @param element
     * @param postId
     * @param profileId
     * @returns
     */
    async function mountHiddenCard(
      element: HTMLElement,
      postId: string,
      profileId: string,
    ): Promise<OverlayUi> {
      return await createShadowRootUi(ctx, {
        name: HIDDEN_POST_CARD_HOST_TAG,
        position: 'inline',
        anchor: element,
        append: 'last',
        isolateEvents: true,
        // Closed root, same reason as the vote controls island: the page
        // gets the host element, never the shadow root.
        mode: 'closed',
        onMount(uiContainer, shadow, shadowHost) {
          // the sanctioned portal destination inside this boundary; no subset component needs
          // a portal yet, but the target exists per mount so the destination is defined
          overlayTeleportTarget(shadow)
          shadowHost.setAttribute('data-rank-hidden-post-id', postId)
          // the card renders in flow as the blanked target's only content
          shadowHost.style.display = 'block'
          shadowHost.style.width = '100%'
          const app = createApp(HiddenPostCard, {
            postId,
            onShow: () => {
              // the reader's show holds for this page view, then the card
              // unmounts and the post renders in place again
              REVEALED_HIDDEN_POSTS.add(postId)
              unhidePost(element, profileId, postId)
            },
          })
          app.mount(uiContainer)
          return app
        },
        onRemove(mounted) {
          mounted?.unmount()
        },
      })
    }
    /**
     * Blur or unblur the post target according to the auto-blur setting and
     * the post's ranking.
     * @param element - the element that carries the `blurred` class
     * @param profileId
     * @param postId
     * @param ranking
     */
    function processPostBlurAction(
      element: HTMLElement,
      profileId: string,
      postId: string,
      ranking: bigint,
    ): void {
      // abort if this post is the focused post on the page
      if (element.querySelector(SELECTOR.Article.focusedStatusTime) !== null) {
        return
      }
      // a post whose own permalink is the page URL is the focused post even
      // when the DOM gives no describedby marker (guest pages carry none)
      if (window.location.pathname.includes(postId)) {
        return
      }
      // abort/unblur if auto blur posts is disabled
      if (!SETTINGS.autoBlurPosts) {
        if (element.classList.contains('blurred')) {
          unblurPost(element)
        }
        return
      }
      // if post ranking is below default threshold, blur it
      if (ranking < DEFAULT_RANK_THRESHOLD) {
        // post is already blurred, so don't do it again
        if (element.classList.contains('blurred')) {
          // an X re-render can take the overlay host while the blurred cell
          // stays; re-mount the widget so the reader always has the reveal
          if (OVERLAY_UIS.get(element) === undefined) {
            blurPost(element, postId)
          }
          return
        }
        console.log(
          `[rank] blurring post ${profileId}/${postId} (post reputation below threshold)`,
        )
        blurPost(element, postId)
      }
      // otherwise unblur the post
      else {
        // post isn't already blurred, so don't unblur
        if (!element.classList.contains('blurred')) {
          return
        }
        console.log(
          `[rank] unblurring post ${profileId}/${postId} (post reputation at or above threshold)`,
        )
        unblurPost(element)
      }
    }
    /**
     * Blur the post target and mount the blurred-post overlay widget in its
     * own shadow root. The overlay sits inside the blurred element in both
     * modes: the timeline cell wrapper in `app` mode, the guest article in
     * `guest` mode.
     * @param element
     * @param postId
     */
    function blurPost(element: HTMLElement, postId: string): void {
      element.classList.add('blurred')
      // mount the overlay widget in its shadow root; the blur itself is synchronous, the
      // widget appears once the shadow UI is ready
      mountOverlay(element, postId, mode === 'guest' ? 'article' : 'cell')
        .then(ui => {
          OVERLAY_UIS.set(element, ui)
          registerIslandCleanup(ui)
          // the mount is async, so the post may have changed under it: it can leave the DOM, or
          // it can be unblurred before the widget lands. Either way the widget is stale and its
          // unmount path (unblurPost) has already run, so drop it here or it stays on screen.
          if (!element.isConnected || !element.classList.contains('blurred')) {
            ui.remove()
            OVERLAY_UIS.delete(element)
            ISLAND_CLEANUPS.delete(ui.shadowHost)
          }
        })
        .catch(e => {
          // Fail open. A post left blurred with no reveal control is content the reader cannot
          // reach at all, so a mount failure shows the post rather than hiding it forever.
          console.warn('[rank] failed to mount overlay for post', postId, e)
          element.classList.remove('blurred')
        })
    }
    /**
     * Unblur the post target and unmount its overlay widget.
     * @param element
     */
    function unblurPost(element: HTMLElement): void {
      element.classList.remove('blurred')
      // unmount the widget when its host element loses the blur
      const ui = OVERLAY_UIS.get(element)
      if (ui) {
        ui.remove()
        OVERLAY_UIS.delete(element)
        ISLAND_CLEANUPS.delete(ui.shadowHost)
      }
    }
    /**
     * Mount the blurred-post overlay widget for `element` inside its own shadow root (DEV-245).
     *
     * One mount per injected widget: WXT hosts the widget in a custom element appended as the
     * last child of `element`, the exact position the old `document.createElement` button took.
     * In the `article` overlay mode (guest pages) the host itself is styled as an unresponsive
     * box over the article, with the article positioned relative by `host-effects.css`; the
     * widget's button re-enables pointer events on itself.
     * @param element
     * @param postId
     * @param overlayMode
     * @returns
     */
    async function mountOverlay(
      element: HTMLElement,
      postId: string,
      overlayMode: OverlayMode,
    ): Promise<OverlayUi> {
      return await createShadowRootUi(ctx, {
        name: OVERLAY_HOST_TAG,
        position: 'inline',
        anchor: element,
        append: 'last',
        isolateEvents: true,
        // Closed root, same reason as the vote controls island: the page
        // gets the host element, never the shadow root.
        mode: 'closed',
        onMount(uiContainer, shadow, shadowHost) {
          // the sanctioned portal destination inside this boundary; no subset component needs
          // a portal yet, but the target exists per mount so the destination is defined
          overlayTeleportTarget(shadow)
          if (overlayMode === 'article') {
            // the guest article is the blurred element: give the control its own box
            // over the article instead of inheriting the blurred children's geometry
            shadowHost.style.position = 'absolute'
            shadowHost.style.inset = '0'
            shadowHost.style.pointerEvents = 'none'
          }
          shadowHost.setAttribute('data-rank-overlay-post-id', postId)
          // The overlay's tokens pair to X's rendered theme on the same
          // class pair the strip hosts carry, so the cover resolves its
          // wash, hairline, and text from X's theme, never the OS scheme
          // (DEV-653). The set membership rides the island cleanup below,
          // so a removed post leaves the watcher loop.
          THEMED_HOSTS.add(shadowHost)
          applyThemeToHost(shadowHost)
          const app = createApp(BlurredPostOverlay, {
            postId,
            onReveal: () => {
              revealPost(shadowHost, overlayMode)
            },
          })
          app.mount(uiContainer)
          return app
        },
        onRemove(mounted) {
          mounted?.unmount()
        },
      })
    }
    /**
     * Reveal a blurred post: activate the post article the overlay belongs to.
     * In the `cell` mode the overlay sits next to the wrapper containing the
     * article; in the `article` mode the overlay lives inside the guest
     * article, and activation follows its status link.
     * @param shadowHost
     * @param overlayMode
     */
    function revealPost(shadowHost: HTMLElement, overlayMode: OverlayMode): void {
      if (overlayMode === 'article') {
        const link = shadowHost.parentElement?.querySelector(
          SELECTOR.Guest.statusLink,
        )
        ;(link as HTMLAnchorElement | null)?.click()
        return
      }
      const article = shadowHost.previousElementSibling?.querySelector('article')
      ;(article as HTMLElement | null)?.click()
    }
    /**
     * Register an island's disposer on the removal map. The disposer runs at
     * most once, whether the post leaves the DOM or the pipeline unmounts the
     * island itself, and drops the host from the strip registries so the
     * theme and wallet watchers never touch a dead island.
     * @param ui
     */
    function registerIslandCleanup(ui: OverlayUi): void {
      let disposed = false
      ISLAND_CLEANUPS.set(ui.shadowHost, () => {
        if (disposed) {
          return
        }
        disposed = true
        ACTIVE_STRIPS.delete(ui.shadowHost)
        THEMED_HOSTS.delete(ui.shadowHost)
        ui.remove()
      })
    }
    /**
     * Dispose one injected island host: unmount its Vue app and remove it.
     * @param host
     */
    function disposeIsland(host: HTMLElement): void {
      const dispose = ISLAND_CLEANUPS.get(host)
      if (!dispose) {
        return
      }
      ISLAND_CLEANUPS.delete(host)
      dispose()
    }
    /**
     * Set the ledger-derived badge state on the gathered avatar containers
     * (DEV-635). Avatars are grouped per profile, and each group reads one
     * state off the own-vote ledger: neutral until the wallet's own paid
     * vote on a post by that profile, revealed after (the reveal is per
     * profile). No reputation fetch happens here; the ledger is the badge's
     * only input, and a profile's sentiment stays off the host page. An
     * avatar whose attribute, sentence, and size class already match is
     * skipped, so observer passes stay cheap.
     * @param avatars
     */
    async function processAvatarElements(avatars: HTMLElement[]): Promise<void> {
      if (avatars.length === 0) {
        return
      }
      const ledger = await voteLedgerStore.getEntries()
      // Parse elements for unique profileIds and collect associated avatar elements
      const avatarsByProfile = new Map<string, HTMLElement[]>()
      for (const avatar of avatars) {
        const profileId = Parser.Twitter.Article.profileIdFromAvatar(avatar)
        if (!profileId) {
          continue
        }
        // skip avatars whose badge state already matches the ledger
        const state = avatarBadgeStateForProfile(ledger, profileId)
        if (
          avatar.getAttribute(AVATAR_BADGE_ATTRIBUTE) === state &&
          avatar.getAttribute('aria-label') === avatarBadgeLabel(state) &&
          avatar.className.includes('avatar-reputation')
        ) {
          continue
        }
        const group = avatarsByProfile.get(profileId)
        if (group) {
          group.push(avatar)
        } else {
          avatarsByProfile.set(profileId, [avatar])
        }
      }
      // process all elements that were found
      for (const [profileId, group] of avatarsByProfile) {
        const state = avatarBadgeStateForProfile(ledger, profileId)
        for (const avatar of group) {
          try {
            // the attribute carries the state to the host-effects stylesheet;
            // the sentence is the badge's accessible name (frame 31)
            avatar.setAttribute(AVATAR_BADGE_ATTRIBUTE, state)
            avatar.setAttribute('aria-label', avatarBadgeLabel(state))
            setProfileAvatarBadge(avatar)
          } catch (e) {
            // warn and skip
            console.warn('[rank] failed to set avatar badge', profileId, e)
          }
        }
      }
    }
    /**
     * Set the badge on the provided avatar element according to its width
     * @param avatar
     */
    function setProfileAvatarBadge(avatar: HTMLElement): void {
      const elementWidth =
        Number.parseFloat(getComputedStyle(avatar).width) || avatar.offsetWidth
      if (elementWidth === 0) {
        return
      }
      // ~24px: e.g. embedded post avatars (i.e. quote tweets)
      let newClassName: string
      if (elementWidth <= 24) {
        newClassName = 'quote-tweet-avatar-reputation'
      }
      // ~32px: e.g. profile avatars on notifications such as likes
      else if (elementWidth <= 32) {
        newClassName = 'notification-avatar-reputation'
      }
      // ~40px: e.g. profile avatars on timeline posts
      else if (elementWidth <= 40) {
        newClassName = 'avatar-reputation'
      }
      // ~64px: e.g. profile avatars on popup elements such as hovercards
      else if (elementWidth <= 64) {
        newClassName = 'popup-avatar-reputation'
      }
      // default; assume profile avatar
      else {
        newClassName = 'profile-avatar-reputation'
      }
      // set or replace the badge class on the avatar element
      const existingClassName = Array.from(avatar.classList).find(
        className => className.includes('avatar-reputation'),
      )
      if (existingClassName) {
        avatar.classList.replace(existingClassName, newClassName)
      } else {
        avatar.classList.add(newClassName)
      }
    }
  },
})
