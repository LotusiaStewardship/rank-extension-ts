# Contributing

## Setup

```sh
mise install
npm ci
npm run verify
```

`npm ci` installs the locked dependencies and runs `wxt prepare` through the
`postinstall` hook. `npm run verify` is the contract: it runs
`vue-tsc --noEmit` and `vitest run`, the same command CI runs.

## Branches

- Branch from `master`, keep it alive for less than two days.
- One logical change per branch. If it needs a week, ship it behind a flag.

## Commits

Use `type(scope): summary` with types `feat`, `fix`, `docs`, `refactor`,
`test`, and `chore`. Sign commits off with `git commit -s` so every commit
carries a `Signed-off-by` trailer.

## Before you commit

- [ ] `npm run verify` passes
- [ ] New behavior has a test that fails without the change
- [ ] No generated files staged (`.wxt/`, `.output/`, `dist/`)

## Pull requests

- Push the card branch and open a PR into its target base: the feature branch
  when one exists, otherwise the default branch. The PR title carries the card
  key (`LOTU-12: <summary>`).
- PR CI must be green at the reviewed head; the review gate and the readiness
  check must pass before the owner reviews.
- The owner reviews and merges. Never push the default branch, merge, rebase a
  pushed branch, or force-push.

Keep pull requests small and review them for design before style. Link the
issue or task the change closes. Do not load a built extension in a browser to
test a pull request: its background registers an instance with the live API and
initializes a wallet.
