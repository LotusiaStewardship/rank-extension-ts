# AGENTS.md

Last verified: 2026-12-18

> A line belongs here only if the agent cannot discover it from the code,
> getting it wrong is expensive, and it changes an action the agent takes.

## Commands

- Install: `npm install` (never pnpm; npm is the only package manager this
  repository uses, and `package-lock.json` is the lockfile of record)
- Verify: `npm run verify` — the shrink-only typecheck gate, vitest,
  then the chrome and firefox builds. This is the contract; green means
  all four.
- Narrower: `npm run typecheck`, `npm run test`, `npm run build`,
  `npm run build:firefox`
- Optional alias: the `justfile` recipes (`just verify`, `just test`,
  `just typecheck`, `just build`, `just build-firefox`) wrap the npm
  scripts; `mise.toml` mirrors `.nvmrc` (node 24). Neither adds
  behavior; the npm contract is the only source of truth.
- Not a gate: `npm run compile` (legacy debt). Its output is never
  evidence of green.

## Non-obvious facts

- **WXT auto-imports scan `utils/`.** Exports of `utils/*` are injected
  into entrypoint code without an import statement, and the generated
  import map is only visible to WXT builds. The background modules import
  their utils names explicitly, and vitest stands in
  for the auto-imported `storage`/`browser` globals in
  `__tests__/setup/wxt-globals.ts`. Never nest an enum inside `utils/`;
  it breaks the dev import map at server start.
- **The typecheck baseline only shrinks.** `typecheck-baseline.json` is
  empty (`{"allowlist": []}`) and the gate reports 0 allowlisted errors.
  The list may only shrink: a fix must remove entries, and a new entry
  needs a written reason and a removal path. `npm run compile` predates
  this gate and is not evidence.
- **`tsconfig.json` replaces, not extends, the generated paths.** The
  root `paths` table must restate every alias `.wxt/tsconfig.json`
  generates; the typecheck gate verifies the table and fails loudly
  otherwise.
- **Characterization pins are load-bearing.** The suite in `__tests__/`
  pins BIP44 vectors, OP_RETURN bytes, send and consolidation semantics,
  instance proof-of-work, BlockDataSig headers, and parser output on
  saved fixtures. A changed pin is a reviewed protocol or behavior
  decision, never a test edit to make a build pass.
- **The wallet class fields are arrow functions.** They bind at
  construction: a helper grabbed from one `WalletManager` always runs
  against that manager, and `.call(other)` silently ignores the rebinding.
  Tests construct a fresh manager per scenario.
- **Keys stay in Wallet.** Seed phrase, xprv, and WIF never reach the
  content script, a page, a service, or a log line (ADR-0003 for v2.0
  storage parity; hardening is tracked separately).
- **`@lotusia/theme` and `@lotusia/ui` are restricted npm packages at an
  exact pin** (0.13.0). `.npmrc` maps the scope with no secret; CI binds
  `secrets.NPM_TOKEN`. Never commit a token, never ask for one. The
  `@lotusia/*` packages move as a fixed group: re-pinning a consumer is
  release work, not feature work.
- **The built extension must never be loaded in a browser** by an agent
  or a test: its background registers an instance with the live API and
  initializes a wallet. Verification is `npm run verify`, not a browser.
- **Public-safe card writes.** The project carries a public roadmap
  label: Linear writes stay free of secrets and internal hostnames.
- **Public code carries no internal identifiers.** Comments, file
  headers, test names, flags, and string literals never carry the Linear
  DEV card numbers, role names, or change journals; provenance lives in
  commit messages and the card. ADR references are allowed because
  `docs/adr/` is published in this repository.
- **Rendered copy has no emojis and no em dashes**, in any artifact.

## Boundaries

- Always: run `npm run verify` before finishing; add a test for changed
  behavior; update the context docs when a term, boundary, or contract
  moves.
- Ask first: new dependencies, storage key or shape changes, protocol
  envelope changes, CI config, ADR edits, licence files (LICENSE carries
  a Steward-owned pending change; wave branches never touch it).
- Never: commit a secret-shaped file (the pre-commit hook refuses),
  push from a wave branch, load the built extension in a browser, or
  change a characterization pin without a decision on record.

## AgentiveStack workflow

Follow `spec` then `domain`, with `tdd` inside a context; reach for
`holistic`, `architect`, `qa`, or opt-in `slice` as needed. Shared model:
`docs/CONTEXT_MAP.md`, `docs/UBIQUITOUS_LANGUAGE.md`, and
`docs/contexts/{wallet,curation,protocol}/CONTEXT.md`. Update them
whenever a term, boundary, or contract changes.

## Accepted findings

- Shape classifier: repo-blueprint reads this repository as `library` at
  low confidence; the Steward confirmed the true archetype is
  `extension`, language `ts` (2026-12-06).
- G2 resolution (2026-12-12): the pipeline's standards govern, not the
  scaffold's template bytes. The archetype's required-after-scaffolding
  files are satisfied as follows: README.md and AGENTS.md authored,
  manifest.json generated by WXT into `.output/` at build time (the
  manifest source lives in `wxt.config.ts` and is never tracked), and
  justfile + mise.toml added as thin delegates to the npm contract.
- WXT-reality layout deviations from the scaffold, deliberate: the
  manifest is generated, not tracked; ADRs live in `docs/adr/`
  (singular), the dashboard house convention, not the scaffold's
  `docs/adrs/`; tests live in `__tests__/` beside WXT's `entrypoints/`
  and `utils/`, not the scaffold's `tests/`. The scaffold's `src/`
  layout does not exist here because WXT owns the entrypoint structure.
- The 2026-12-06 audit findings RB004, RB006, RB007, RB010, RB016,
  RB017, RB021, RB022, RB029 are addressed on this branch (substrate and
  docs commits); RB024 (recorded structural assessment, REPO.md) remains
  open with the scaffold apply leg.
- Pinned v1 sharp edges recorded as characterization values, decisions
  owed to later waves: silent profileId lowercasing, the variable-length
  twitter postId the SDK decoder cannot read, the Authorization
  builder/parser base64 mismatch, the never-firing
  `needsUtxoConsolidation`, and the 10-digit blockheight truncation.

## Structure

This file covers `rank-extension-ts` only. For a generated structural
assessment, read `REPO.md` (generated with the repo-blueprint pipeline,
not loaded automatically).
