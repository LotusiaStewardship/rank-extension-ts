# Curation context contract

**Last updated:** 2026-12-12

## Responsibility

Curation is the on-page X surface: it reads the page DOM through the
Selector table, extracts identities through the Parser table, renders
the rank strip (the Endorse/Flag vote control, avatar
reputation badges, the blurred overlay), and forwards vote intents to
Wallet through the background runtime. It never touches key material
and never signs. The surface is built on vanilla DOM only: plain
`querySelector` strings and element parsers, with Vue islands mounted
in shadow roots; there is no jQuery in the content script or its
bundle.

## Owns

- **Selectors and parsers (`entrypoints/twitter.content/dom.ts`):** the
  Selector and Parser tables as complete `querySelector` strings and
  element functions, pinned on saved fixtures in
  `__tests__/characterization-dom.test.ts`. Two DOM families live side
  by side: the logged-in application DOM (React root, `data-testid`
  attributes) under `Selector.Twitter.Container` and
  `Selector.Twitter.Article`, and the server-rendered logged-out guest
  DOM (plain `article` elements, status link, plain profile link,
  `div.x-avatar`) isolated under `Selector.Twitter.Guest`.
- **The attach and sweep contract:** the script waits bounded for
  either the logged-in root or a guest post article, branches on which
  appeared, and sweeps every post already in the document BEFORE the
  mutation observer attaches, so server-rendered guest articles are
  processed without waiting for a mutation.
- **Rank strip and presentation:** one Vue island per post action
  row composing `LVoteControl` from `@lotusia/ui` (overlay-legal in the
  ui package's manifest), speaking the public Endorse/Flag vocabulary,
  and the `BlurredPostOverlay` and `HiddenPostCard` shadow surfaces,
  plus the host-page effects stylesheet (hide, blur, avatar reputation
  badges) injected into `document.head`. Auto-hide replaces the post's
  contents with the hidden-post card in place, so the element stays in
  the thread and thread structure survives (DEV-662), and a hidden post
  carries no rank strip; showing the post restores both. Guest pages
  get the read-only strip, ranking fetch, hide, blur, and reveal;
  badges are logged-in only.
- **Post and profile metadata caches:** `PostMeta` and `ProfileMeta`
  (has voted, sats, txids) persisted per script payload in
  `chrome.storage.local`, served from the background instance store.
  The persisted per-post vote metadata is the voted-state cache that a
  remounted vote island restores from.
- **Shadow styling:** `shadow.css` importing `@lotusia/theme` and
  `@lotusia/ui/base.css` inside the shadow boundary; Tailwind with
  explicit source allowlists (`source(none)` plus `@source`).

## Invariants

1. **No key material, ever.** The content script receives rendered state
   and sends intents; it cannot display or hold a seed phrase, xprv, or
   WIF.
2. **One direction of intent.** Curation proposes a vote (platform,
   profileId, postId, sentiment); Wallet decides whether and how it is
   signed.
3. **Identity is lowercase.** Profile ids are lowercased before they
   reach Wallet's OP_RETURN encoding; the fixtures pin the current
   behavior.
4. **The overlay stays inside its shadow boundary.** Theme tokens and
   the ui focus ring resolve from the imports the shadow stylesheet
   makes; nothing leaks into the host page's DOM outside the overlay.
5. **A parser change is a fixture change.** The saved DOM fixtures are
   the record of the X shapes this surface supports; a parser edit that
   changes a pinned result is a reviewed compatibility event.
6. **Public vocabulary in rendered copy.** The rank strip speaks
   Endorse and Flag; Upvote and Downvote never appear in UI copy.
7. **Host-page effects are `--rank-` namespaced.** The host stylesheet
   declares every custom property on the extension-owned rules that
   consume it and carries no reset, so the host page can neither win
   nor lose unpredictably against it.

## Contracts

### Requires (upstream)

- **Wallet (background messaging):** wallet display state, vote
  submission, post/profile meta persistence.
- **Protocol:** cached rankings and auth'd API results arrive through
  the background runtime.
- **`@lotusia/theme`, `@lotusia/ui` (pinned):** tokens, the overlay
  primitives, the overlay-legal vote control, and the rank strip.

### Exposes (downstream)

- **The X page:** the mutated timeline on both logged-in and guest
  pages. The page never learns anything about keys or storage; only
  rendered rank state and vote affordances enter its DOM.

## Deliberate gaps (v2 rebuild)

- **Guest badges and vote actions are deferred,** as DEV-402 scoped
  them: guest pages get the read-only strip, ranking fetch, hide, blur,
  and reveal; badges remain logged-in only pending live-DOM
  verification.
- **v1 niceties not carried into the rebuild,** outside the DEV-558
  parity checklist, pending a follow-up decision: the Grok button
  cleanup, notification and direct-message avatar processing, and
  profile popup and profile-stats handling.
- **The revealed per-post counts are carried in the rank strip's meta
  row;** `LVoteControl` itself has no count presentation.

## Open questions

Both live passes remain the real observation and are the Steward's:
the logged-in pass against the DEV-558 parity checklist, and the
logged-out guest pass, which is what closes DEV-402.
