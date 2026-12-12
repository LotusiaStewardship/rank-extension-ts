# ADR-0005 — One verify contract: typecheck, tests, both builds

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

Before W0 the repository had gates but no single command that proved a
change: `npm run typecheck` ran vue-tsc against a shrink-only baseline
(DEV-396), `npm test` ran vitest, and CI built both targets, but CI had
no test step and nothing tied the four together. `npm run compile` (raw
`vue-tsc --noEmit`) predates the baseline gate and cannot vouch for a
run: citing it as a green signal is DEV-396 debt and stays retired.

A rebuild that replaces surfaces surface by surface needs one green
line: characterization pins, the typecheck baseline, and both browser
builds must move together or not at all.

## Decision

`npm run verify` is the contract:
`typecheck && test && build && build:firefox`. CI runs the same single
command. The typecheck baseline (`typecheck-baseline.json`) can only
shrink; a new entry needs a written reason and a removal path. The
characterization suite is part of `test` and pins v1 behavior through
the rebuild.

## Consequences

- **One command proves a change.** Local runs and CI read the same four
  gates in the same order; "green" means all four, never a subset.
- **The baseline is a debt ledger.** Every allowlisted error carries a
  reason; fixing an error without shrinking the baseline fails the gate.
- **Both targets are first-class.** A Chrome-only green is not green;
  Firefox builds every time.
- **`npm run compile` stays retired.** It is not a gate and its output
  is not evidence.
