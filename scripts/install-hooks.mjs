#!/usr/bin/env node
/**
 * Install the tracked hooks for this clone or worktree (RB006).
 *
 * Hooks live in `.githooks/` and are activated per worktree with
 * `git config --worktree core.hooksPath .githooks`, so a linked worktree
 * gets them without touching the shared repository config or any other
 * worktree's hooks. `extensions.worktreeConfig` is enabled first; both
 * steps are idempotent and never fail the install (git may be absent, and
 * the main checkout of a Fusion-managed clone keeps its own hooks).
 */

import { execFileSync } from 'node:child_process'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function git(args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
}

try {
  git(['rev-parse', '--git-dir'])
} catch {
  // Not a git checkout (for example a packaged artifact): nothing to do.
  process.exit(0)
}

try {
  git(['config', 'extensions.worktreeConfig', 'true'])
  git(['config', '--worktree', 'core.hooksPath', '.githooks'])
  console.log('hooks: installed from .githooks for this worktree')
} catch (error) {
  console.warn(`hooks: not installed (${error.message})`)
}
