# Curation context contract

**Last updated:** 2026-12-12

## Responsibility

Curation is the on-page X surface: it reads the timeline DOM through the
Selector table, extracts identities through the Parser table, renders
the RANK presentation (vote buttons, rank badges, the blurred overlay),
and forwards vote intents to Wallet through the background runtime. It
never touches key material and never signs.

## Owns

- **Selectors and parsers (`entrypoints/twitter.content/`):** the
  Selector table for today's X DOM and the Parser table that turns
  elements into profile and post ids, pinned on saved fixtures in
  `__tests__/characterization-parser.test.ts`.
- **Vote buttons and presentation:** the mutation of X's action rows,
  the upvote/downvote affordances (renamed Endorse/Flag in the rebuild),
  rank badges, and the `BlurredPostOverlay` shadow surface consuming
  `@lotusia/ui`.
- **Post and profile metadata caches:** `PostMeta` and `ProfileMeta`
  (has voted, sats, txids) persisted per script payload in
  `chrome.storage.local`, served from the background instance store.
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

## Contracts

### Requires (upstream)

- **Wallet (background messaging):** wallet display state, vote
  submission, post/profile meta persistence.
- **Protocol:** cached rankings and auth'd API results arrive through
  the background runtime.
- **`@lotusia/theme`, `@lotusia/ui` (pinned):** tokens and the overlay
  primitives.

### Exposes (downstream)

- **The X page:** the mutated timeline. The page never learns anything
  about keys or storage; only rendered rank state and vote affordances
  enter its DOM.

## Open questions

The X logged-out (guest) DOM support is W3's scope (closes DEV-402 on a
passing guest pass); today's selectors assume the logged-in shapes the
fixtures pin.
