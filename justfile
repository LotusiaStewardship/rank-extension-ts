# Thin delegates to the npm contract. The scripts in package.json are the
# single source of truth; these recipes add no behavior and no flags.
# Recipe names use hyphens because `just` reserves `:` for dependencies,
# so `build:firefox` is reached as `just build-firefox`.

default:
    @just --list

verify:
    npm run verify

test:
    npm run test

typecheck:
    npm run typecheck

build:
    npm run build

build-firefox:
    npm run build:firefox
