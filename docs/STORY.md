# rank-extension-ts: the human story

> A WXT Manifest V3 browser extension that overlays a burn-based RANK voting system on X.com, with a built-in Lotus wallet (source: README.md; AGENTS.md).

## Purpose

rank-extension-ts adds a voting system to social media platforms that cannot be influenced by Big Tech; it overlays an external voting system on X.com, where votes are cast by burning Lotus from a built-in wallet (source: README.md). It is a WXT Manifest V3 extension with a background wallet service worker, a content script, and a Vue popup (source: AGENTS.md; docs/CONTEXT_MAP.md).

## Who it serves

- X.com users who curate content by burning Lotus to endorse or flag posts and profiles (source: README.md; docs/UBIQUITOUS_LANGUAGE.md).
- The Lotusia ecosystem, where the RANK Chrome extension is the primary curation tool and the user-facing value proposition (source: monorepo/stewardship/GUIDEPOST.md; D-013).

## Non-negotiables

- The curation layer is the product; the wallet remains fully functional but is reached as a means to an end (source: D-013; monorepo/stewardship/GUIDEPOST.md).
- Only `twitter` is a configured platform today; the X.com content script parses posts and profiles and injects vote controls (source: docs/UBIQUITOUS_LANGUAGE.md).
- Wallet mutations go through background `WalletManager` messaging handlers, which assert the message sender is this extension (source: AGENTS.md).
- Every send respects the split-marker and chain-anchor rules (source: docs/UBIQUITOUS_LANGUAGE.md; D-021; docs/adrs/README.md).
- The contract is `npm run verify` (`vue-tsc --noEmit` and `vitest run`), the same command CI runs (source: AGENTS.md; CONTRIBUTING.md).
- A built extension is never loaded in a browser during development, and `dist/`, `.output/`, `.wxt/`, seed phrases, and wallet state are never committed (source: AGENTS.md).
- The repository is the `extension` archetype by override; repo-blueprint classifies it as `library` at low confidence (source: AGENTS.md).
- The repository carries the MIT license (source: LICENSE; README.md).

## Scope

In scope: the background wallet and instance services, the X.com content script, the popup UI, and the shared settings contract (source: docs/CONTEXT_MAP.md; README.md).

Out of scope: Firefox and Safari builds (listed as coming soon), platforms beyond X, and the dashboard's read-only reflection (source: README.md; monorepo/stewardship/GUIDEPOST.md).

## Why, and where its record lives

- The guidepost names the RANK Chrome extension as the curation layer: without it there is nothing for a user to do with a reputation score (source: monorepo/stewardship/GUIDEPOST.md).
- Wallet demotion, platform expansion targets, and dropped Farcaster are recorded as D-013, D-011, and D-012; the expansion targets after X are YouTube, Reddit, Substack/Medium, and Bluesky (source: D-013; D-011; D-012).
- Replay-protection rules consumed here are specified upstream (source: D-019; D-021; docs/adrs/README.md).
- `TODO(owner): What is the platform sequence for the extension's expansion targets, given that the guidepost records the ordering as open?`
