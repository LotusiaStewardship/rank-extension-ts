# Definition of Done

A change is finished when every line below is true. If a line is not
true, the change is not finished. It is in progress and should not be
merged.

- [ ] `npm run verify` passes locally and in CI (typecheck with the
      shrink-only baseline, vitest, both target builds)
- [ ] New behavior has a test that fails without the change
- [ ] Characterization tests still pass; a changed pinned value is a
      reviewed protocol or behavior decision recorded in an ADR or the
      wave card, never a silent test edit
- [ ] The typecheck baseline only shrinks; a new allowlist entry carries
      a written reason and a path to removing it
- [ ] No new dependency without a stated reason; the design model stays
      at its exact pin (`@lotusia/*` move as a fixed group, release work
      only)
- [ ] Keys stay inside Wallet: no seed phrase, xprv, or WIF reaches the
      content script, a page, a service, or a log line
- [ ] Docs touched: README if behavior changed, an ADR if a decision was
      made, the context docs (`docs/CONTEXT_MAP.md`,
      `docs/UBIQUITOUS_LANGUAGE.md`, `docs/contexts/*/CONTEXT.md`) if a
      term, boundary, or contract moved
- [ ] Diff reviewed: scope, deletions, and file list match the card
- [ ] Rendered copy has no emojis and no em dashes; public-facing prose
      is US English
- [ ] The commit carries a DCO sign-off (`git commit -s`) and a
      conventional title
