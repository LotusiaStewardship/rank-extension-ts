# twitter-content context contract

Last updated: 2026-12-18

## Responsibility

Owns the X.com page integration in the isolated-world content script. It parses posts and profiles from the DOM, injects RANK vote buttons and reputation badges, hides ads and Grok UI, blurs or hides low-reputation content according to settings, and sends votes through the wallet messaging contract.

## Owns

- `entrypoints/twitter.content/index.ts`: content script entrypoint, attach and sweep, DOM mutation handlers, caches, ranking fetches, shadow-root island lifecycles, and vote submission.
- `entrypoints/twitter.content/dom.ts`: the `Selector` and `Parser` tables for the logged-in app and the server-rendered guest DOM, pinned on saved fixtures.
- `entrypoints/twitter.content/strip.ts`: the pure rank strip state model, vote-direction derivation, theme helpers, and RANK response validation.
- `entrypoints/twitter.content/hidden-post.ts`: the pure hidden-post DOM state helpers.
- `entrypoints/twitter.content/constants.ts`: the cache expiry, island host tags and attributes, and the voting explainer URL.
- `entrypoints/twitter.content/RankStrip.vue`, `entrypoints/twitter.content/BlurredPostOverlay.vue`, and `entrypoints/twitter.content/HiddenPostCard.vue`: the shadow-root Vue islands for the vote strip, the blurred-post cover, and the hidden-post card.
- `entrypoints/twitter.content/shadow.css` and `entrypoints/twitter.content/host-effects.css`: shadow-boundary styling and the host-page hide, blur, and avatar-badge effects.

## Invariants

- The content script matches `https://*.x.com/*` and `https://x.com/*`, runs in `world: 'ISOLATED'` at `runAt: 'document_end'`, and waits up to 15 seconds for `div#react-root` or a guest post article. If neither appears it logs a diagnosable error and exits without observing an undefined node.
- Selectors and parser tables stay beside the content entrypoint in `dom.ts`; both are `entrypoints/` modules, not `utils/` modules, because WXT auto-imports scan that area.
- Promoted posts marked by the ad placement wrapper are hidden unless the current path contains the post ID.
- The rank strip mounts as one shadow-root island per post: below the action row on the app, and as the article's last child on guest pages. The paid RANK output targets the clicked post; up to two neutral RANK outputs are added for other cached posts, and neutral outputs carry zero satoshis.
- The strip offers no vote actions until the wallet is initialized (script payload present) and the `local:migration:completed` marker has landed; the marker is read at startup, watched for changes, and checked again in the cast handler. A pending v1 migration keeps the strip locked in the no-wallet state.
- Post ranking uses `DEFAULT_RANK_THRESHOLD` (`0n`). When `autoBlurPosts` is enabled, posts below the threshold get the `blurred` class and the blurred-post overlay ("Hidden by your settings" with "Show post"); the focused post of a thread is never blurred.
- Profile auto-hide requires `autoHideProfiles`, checks the profile ranking against `autoHideThreshold` (converted from XPI to satoshis), optionally checks the positive vote ratio threshold, and respects `autoHideIfDownvoted`. It never hides the root post of a thread or content on the author's profile page.
- Ranking data is cached in memory and refreshed by a 5-second interval that pauses on scroll and skips the post currently submitting a vote. A non-2xx status, an error body, a non-JSON body, or a network failure is an error, never a neutral ranking: a failed refresh keeps the prior cached value.
- Settings and the wallet script payload are loaded from shared stores at startup and updated by storage watchers.

## Contracts

Consumes `walletMessaging` (`content-script:submitRankVote`), `walletStore` (`scriptPayload` and its storage item), `instanceStore` (`getPostMeta`, `setPostMeta`, `saveProfileMeta`), and `settingsStore` storage items. Calls the RANK API at `https://rank.lotusia.org/api/v1/twitter/...` and appends the wallet script payload as a query parameter when available.

Exposes nothing outside its page world except the DOM mutations and messages sent to the background. It relies on the background composition root's sender validation and on wallet confirmation through the RANK transaction path.

## Open questions

- Rendered X behavior is verified in the browser only; the unit suite pins the pure DOM tables, strip state, hidden-post mechanics, and RANK response reader on saved fixtures. A built extension must never be loaded manually because it contacts the live API.
- Guest pages carry no testid avatars, so the badge leg stays app-only and guest avatars show no reputation badge.
