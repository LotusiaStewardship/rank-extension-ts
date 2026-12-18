# twitter-content context contract

Last updated: 2026-12-17

## Responsibility

Owns the X.com page integration in the isolated-world content script. It parses posts and profiles from the DOM, injects RANK vote buttons and reputation badges, hides ads and Grok UI, blurs or hides low-reputation content according to settings, and sends votes through the wallet messaging contract.

## Owns

- `entrypoints/twitter.content/index.ts`: content script entrypoint, DOM mutation handlers, caches, ranking fetches, and vote submission.
- `entrypoints/twitter.content/parser.ts`: `Parser.Twitter` URL and DOM parsing helpers.
- `entrypoints/twitter.content/selector.ts`: `Selector.Twitter` jQuery selectors for containers, articles, buttons, avatars, and Grok elements.
- `entrypoints/twitter.content/constants.ts` and `assets/`: vote arrow SVGs, `ROOT_URL`, and the 5-second cache expiry interval.
- `entrypoints/twitter.content/style.css`: blur, badge, and button styles.
- `utils/types.ts`: the `Mutator` interface implemented by the added and removed mutators.

## Invariants

- The content script matches `https://*.x.com/*` and `https://x.com/*`, runs in `world: 'ISOLATED'` at `runAt: 'document_end'`, and waits up to 15 seconds for `div#react-root`. If the root never appears it logs a diagnosable error and exits without observing an undefined node.
- Selectors and parser logic stay beside the content entrypoint; both are `entrypoints/` modules, not `utils/` modules, because WXT auto-imports scan that area.
- Ads are hidden unless the current path contains the post ID. Grok action, profile summary, ask, scroll-list, and drawer elements are hidden.
- Vote buttons replace the existing like and unlike button container in each action row. The paid RANK output targets the clicked post; up to two neutral RANK outputs are added for other cached posts, and neutral outputs carry zero satoshis.
- The strip offers no vote actions until the wallet is initialized (script payload present) and the `local:migration:completed` marker has landed; the marker is read at startup, watched for changes, and checked again in the cast handler. A pending v1 migration keeps the strip locked in the no-wallet state.
- Post ranking uses `DEFAULT_RANK_THRESHOLD` (`0n`). When `autoBlurPosts` is enabled, posts below the threshold get the `blurred` class and a "Post has poor reputation, click to view" overlay; the focused post of a thread is never blurred.
- Profile auto-hide requires `autoHideProfiles`, checks the profile ranking against `autoHideThreshold` (converted from XPI to satoshis), optionally checks the positive vote ratio threshold, and respects `autoHideIfDownvoted`. It never hides the root post of a thread or content on the author's profile page.
- Ranking data is cached in memory and refreshed by a 5-second interval that pauses on scroll and skips the post currently submitting a vote. A non-2xx status, an error body, a non-JSON body, or a network failure is an error, never a neutral ranking: a failed refresh keeps the prior cached value.
- Settings and the wallet script payload are loaded from shared stores at startup and updated by storage watchers.

## Contracts

Consumes `walletMessaging` (`content-script:submitRankVote`), `walletStore` (`scriptPayload` and its storage item), `instanceStore` (`getPostMeta`, `setPostMeta`, `saveProfileMeta`), and `settingsStore` storage items. Calls the RANK API at `https://rank.lotusia.org/api/v1/twitter/...` and appends the wallet script payload as a query parameter when available.

Exposes nothing outside its page world except the DOM mutations and messages sent to the background. It relies on the background composition root's sender validation and on wallet confirmation through the RANK transaction path.

## Open questions

- The content script has no unit tests; selector and parser behavior is verified only in the browser, and a built extension must not be loaded manually because it contacts the live API.
- `processProfileStats` and several notification, conversation, and profile-popup mutators are present but currently unused in the mutation dispatch. The profile stats handler is incomplete.
- `pro.x.com` links can carry a leading `https://twitter.com`; two code paths strip it, but parser helpers do not strip it everywhere.
