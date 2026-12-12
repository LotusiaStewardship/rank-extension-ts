# Contributing

## Setup

```sh
npm install
npm run verify
```

`npm install` also activates this clone's git hooks from `.githooks/`
(conventional commit title and DCO sign-off, plus a secret-shaped
filename check on staged files).

## Toolchain

Node 24 (`.nvmrc`, mirrored by `mise.toml`) and npm 11. The `engines`
field in `package.json` records the same floor; `npm ci` installs
exactly from `package-lock.json`, and CI builds from the same lockfile.

Optional: the `justfile` recipes wrap the npm scripts one for one (`just
verify`, `just build-firefox`, and so on); package.json stays the single
source of truth.

## Branches

- Branch from `master` (or the epic branch your work belongs to), keep
  branches short-lived.
- One logical change per branch; the branch name carries the Linear
  card, for example `maff1989/dev-556-v2-w0-substrate-and-characterization-tests`.

## Commits

`type(scope): summary` with a DCO sign-off. Types: `feat`, `fix`,
`docs`, `refactor`, `test`, `chore`, `build`, `ci`, `perf`, `revert`.

```sh
git commit -s
```

The `commit-msg` hook rejects an unconventional title or a missing
`Signed-off-by` trailer.

## Before you commit

- [ ] `npm run verify` passes (typecheck with a shrink-only baseline,
      vitest, both target builds)
- [ ] New behavior has a test that fails without the change
- [ ] Characterization tests still pass; a changed pinned value means a
      deliberate, reviewed protocol or behavior change, never a cleanup
- [ ] Shared domain docs updated if a term, boundary, or contract
      changed (`docs/CONTEXT_MAP.md`, `docs/UBIQUITOUS_LANGUAGE.md`,
      `docs/contexts/*/CONTEXT.md`)
- [ ] No generated files staged (`package-lock.json` is the exception:
      commit it)

## What does not belong here

The extension owns keys, wallet state, curation votes, and the
dashboard-extension handshake. It does not index the chain, compute
rankings, or render the public dashboard; those live in
`rank-backend-ts` and `rank-dashboard`. Protocol and SDK changes belong
in `xpi-ts`, consumed here through a pinned release.
