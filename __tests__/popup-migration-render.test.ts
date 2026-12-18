// @vitest-environment jsdom
/**
 * Render: the v1 migration gate screen (DEV-670, frames 40-44).
 *
 * The detected state proves the header with the empty balance badge, the
 * serif title, the quiet lede, the four inventory rows in the summary
 * card, the primary Continue, and the untouched-data line. The migrating
 * and done states prove the polite status lines, the locked action, the
 * progress line, and the handoff to the glance after the marker lands.
 * The failed state proves the warning notice, Retry, and the recovery
 * phrase import link. The marker write is the only store call the screen
 * makes; it never routes through popup:initializeWallet or touches the
 * backup flag.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, nextTick, h } from 'vue'
import type { App } from 'vue'
import Migration from '@/entrypoints/popup/migration/Migration.vue'
import { MIGRATION_DONE_DELAY_MS } from '@/entrypoints/popup/migration/state'
import type { MigrationSummary } from '@/entrypoints/background/modules/migration'

/** The marker write the screen calls on Continue */
const setCompleted = vi.hoisted(() => vi.fn())

vi.mock('@/entrypoints/background/stores/migration', () => ({
  migrationStore: { setCompleted },
}))

/** The characterization address from the BIP44 vectors */
const ADDRESS = 'lotus_16PSJQrF8xbn6NmvRVM9sD12HvsyuQjLQNkQN6UG1'
/** The shortened display form the popup shares */
const SHORT_ADDRESS = 'lotus_16PSJQ…6UG1'
/** A funded v1 wallet: 12,480 XPI */
const SUMMARY: MigrationSummary = {
  address: ADDRESS,
  totalBalance: '12480000000',
  registered: true,
}

/** The mounted apps, unmounted in afterEach so no timer outlives a test */
const mountedApps: Array<App> = []
/** The mount points, removed in afterEach */
const mountPoints: Array<HTMLElement> = []

/** Mount the migration screen with the test summary and listeners */
function mountMigration(
  listeners: { onComplete?: () => void; onImport?: () => void } = {},
  summary: MigrationSummary = SUMMARY,
): HTMLElement {
  const root = document.createElement('div')
  document.body.appendChild(root)
  mountPoints.push(root)
  const app = createApp({
    render: () =>
      h(Migration, {
        summary,
        onComplete: listeners.onComplete ?? (() => undefined),
        onImport: listeners.onImport ?? (() => undefined),
      }),
  })
  app.mount(root)
  mountedApps.push(app)
  return root
}

/** Let async handlers and renders settle */
async function settle(): Promise<void> {
  await nextTick()
  await Promise.resolve()
  await Promise.resolve()
  await nextTick()
}

/** Click an element by test id and let async handlers settle */
async function click(root: HTMLElement, testId: string): Promise<void> {
  const target = root.querySelector(
    `[data-testid="${testId}"]`,
  ) as HTMLElement | null
  if (!target) {
    throw new Error(`no element for ${testId}`)
  }
  target.click()
  await settle()
}

/** The summary rows' terms and values in DOM order */
function summaryRows(root: HTMLElement): Array<{
  term: string
  value: string
  numeric: boolean
  success: boolean
}> {
  return Array.from(
    root.querySelectorAll('[data-testid="migration-summary-rows"] > div'),
  ).map(row => {
    const dd = row.querySelector('dd')
    return {
      term: (row.querySelector('dt')?.textContent ?? '').trim(),
      value: (dd?.textContent ?? '').trim(),
      numeric: dd?.hasAttribute('data-numeric') === true,
      success: dd?.className.includes('text-success') === true,
    }
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  setCompleted.mockResolvedValue(undefined)
})

afterEach(() => {
  mountedApps.splice(0).forEach(app => app.unmount())
  mountPoints.splice(0).forEach(el => el.remove())
  vi.useRealTimers()
})

describe('the detected state (frames 40-41)', () => {
  it('renders the header, title, lede, and the four rows of what moves', () => {
    const root = mountMigration()

    // header: wordmark and the empty balance badge with its accessible name
    const header = root.querySelector('header') as HTMLElement
    expect(header.textContent).toContain('Lotusia')
    expect(header.textContent).toContain('RANK')
    const badge = root.querySelector(
      '[data-testid="migration-balance"]',
    ) as HTMLElement
    expect(badge.textContent).toContain('-')
    expect(badge.textContent).toContain('No balance yet')
    expect(badge.textContent).not.toMatch(/[—–]/)

    // title and lede
    expect(
      root.querySelector('[data-testid="migration-title"]')?.textContent,
    ).toBe('A v1 wallet was found.')
    expect(
      root.querySelector('[data-testid="migration-lede"]')?.textContent,
    ).toBe(
      'It moves into this extension. Nothing is spent, nothing is sent, and the v1 data stays where it is.',
    )

    // the summary card: eyebrow, four rows, settings note
    const card = root.querySelector(
      '[data-testid="migration-summary-card"]',
    ) as HTMLElement
    expect(card.textContent).toContain('What moves')
    expect(card.textContent).toContain('New settings start at their defaults.')
    const rows = summaryRows(root)
    expect(rows.map(row => row.term)).toEqual([
      'Wallet and balance',
      'Recovery phrase',
      'Registered instance',
      'Votes',
    ])
    expect(rows[0]?.value).toContain('12,480 XPI')
    expect(rows[0]?.value).toContain(SHORT_ADDRESS)
    expect(rows[0]?.numeric).toBe(true)
    expect(rows[1]?.value).toBe('Included')
    expect(rows[2]?.value).toBe('Registered')
    expect(rows[2]?.success).toBe(true)
    expect(rows[3]?.value).toBe('On chain')

    // Continue is the primary action at the 44px touch floor
    const button = root.querySelector(
      '[data-testid="migration-continue"]',
    ) as HTMLButtonElement
    expect(button.textContent?.trim()).toBe('Continue')
    expect(button.className).toContain('min-h-11')
    expect(button.className).toContain('text-[16px]')
    expect(button.disabled).toBe(false)
    expect(root.textContent).toContain(
      'The old extension data is left untouched.',
    )
    // no status or warning notice stands while the gate is ready
    expect(root.querySelector('[role="alert"]')).toBeNull()
    expect(root.querySelector('[role="status"]')).toBeNull()
    // no em dashes and no public sentiment vocabulary
    expect(root.textContent).not.toMatch(/[—–]/)
    expect(root.textContent).not.toMatch(/upvote|downvote/i)
  })

  it('renders an unregistered instance plainly', () => {
    const root = mountMigration(
      {},
      { ...SUMMARY, registered: false, address: '' },
    )
    const rows = summaryRows(root)
    expect(rows[0]?.value).toBe('12,480 XPI')
    expect(rows[0]?.value).not.toContain(SHORT_ADDRESS)
    expect(rows[2]?.value).toBe('Not registered')
    expect(rows[2]?.success).toBe(false)
  })
})

describe('the migrating and done states (frames 42-43)', () => {
  it('locks the action, announces migrating, then announces done and hands off', async () => {
    vi.useFakeTimers()
    let resolveWrite: (() => void) | undefined
    setCompleted.mockImplementation(
      () =>
        new Promise<void>(resolve => {
          resolveWrite = resolve
        }),
    )
    let completions = 0
    const root = mountMigration({
      onComplete: () => {
        completions += 1
      },
    })

    const button = root.querySelector(
      '[data-testid="migration-continue"]',
    ) as HTMLButtonElement
    button.click()
    await settle()

    // migrating: action locked, polite status, progress, figures still standing
    expect(setCompleted).toHaveBeenCalledTimes(1)
    expect(setCompleted).toHaveBeenCalledWith(true)
    const migratingButton = root.querySelector(
      '[data-testid="migration-continue"]',
    ) as HTMLButtonElement
    expect(migratingButton.disabled).toBe(true)
    expect(migratingButton.textContent?.trim()).toBe('Migrating')
    expect(migratingButton.className).toContain('min-h-11')
    const migratingStatus = root.querySelector(
      '[data-testid="migration-migrating-status"]',
    )
    expect(migratingStatus?.getAttribute('role')).toBe('status')
    expect(migratingStatus?.getAttribute('aria-live')).toBe('polite')
    expect(migratingStatus?.textContent).toContain(
      'Migrating your wallet. Nothing is spent.',
    )
    expect(
      root
        .querySelector('[data-testid="migration-summary-card"]')
        ?.getAttribute('aria-busy'),
    ).toBe('true')
    expect(
      root.querySelector('[data-testid="migration-summary-rows"]')?.textContent,
    ).toContain('12,480 XPI')
    expect(
      root.querySelector('[data-testid="migration-progress"] i')?.className,
    ).toContain('w-[38%]')
    expect(root.textContent).toContain(
      'The old extension data is left untouched.',
    )
    // a second press while migrating does not write again
    migratingButton.click()
    await settle()
    expect(setCompleted).toHaveBeenCalledTimes(1)

    // the marker lands: done announces the handoff and the badge fills
    resolveWrite?.()
    await settle()
    const doneStatus = root.querySelector(
      '[data-testid="migration-done-status"]',
    )
    expect(doneStatus?.getAttribute('role')).toBe('status')
    expect(doneStatus?.getAttribute('aria-live')).toBe('polite')
    expect(doneStatus?.textContent).toContain('Ready. Opening the glance.')
    expect(
      root.querySelector('[data-testid="migration-title"]')?.textContent,
    ).toBe('Your wallet is ready.')
    expect(
      root.querySelector('[data-testid="migration-lede"]')?.textContent,
    ).toBe(
      'Your v1 wallet is now in this extension. Nothing was spent and nothing was sent.',
    )
    expect(
      root.querySelector('[data-testid="migration-balance"]')?.textContent,
    ).toContain('12,480 XPI')
    const doneRows = summaryRows(root)
    expect(doneRows.map(row => row.term)).toEqual([
      'Wallet and balance',
      'Registered instance',
      'Votes',
    ])
    expect(root.textContent).toContain('Moved')
    expect(root.textContent).not.toContain('Recovery phrase')
    expect(
      root.querySelector('[data-testid="migration-progress"] i')?.className,
    ).toContain('w-[72%]')
    // the handoff waits for the brief done frame
    expect(completions).toBe(0)
    await vi.advanceTimersByTimeAsync(MIGRATION_DONE_DELAY_MS)
    expect(completions).toBe(1)
  })
})

describe('the failed state (frame 44)', () => {
  it('shows the warning notice, Retry, and the quiet import link', async () => {
    setCompleted.mockRejectedValueOnce(new Error('storage write failed'))
    const root = mountMigration()
    await click(root, 'migration-continue')

    // the gate stays where it was and the v1 wallet is unchanged
    expect(
      root.querySelector('[data-testid="migration-title"]')?.textContent,
    ).toBe('A v1 wallet was found.')
    expect(summaryRows(root)).toHaveLength(4)
    expect(
      root.querySelector('[data-testid="migration-balance"]')?.textContent,
    ).toContain('No balance yet')
    const notice = root.querySelector(
      '[data-testid="migration-failed-notice"]',
    ) as HTMLElement
    expect(notice).toBeTruthy()
    expect(notice.getAttribute('role')).toBe('alert')
    expect(notice.className).toContain('l-inline-notice--warning')
    expect(notice.textContent).toContain('Migration failed')
    expect(notice.textContent).toContain(
      'Nothing was changed. Your v1 wallet is untouched.',
    )
    const retry = root.querySelector(
      '[data-testid="migration-retry"]',
    ) as HTMLButtonElement
    expect(retry.textContent?.trim()).toBe('Retry')
    expect(retry.className).toContain('min-h-11')
    const importLink = root.querySelector(
      '[data-testid="migration-import-link"]',
    ) as HTMLAnchorElement
    expect(importLink.textContent?.trim()).toBe(
      'Import from the recovery phrase',
    )
    expect(importLink.className).toContain('min-h-11')
    expect(setCompleted).toHaveBeenCalledTimes(1)
    expect(setCompleted).toHaveBeenCalledWith(true)
  })

  it('routes the import link to onboarding without writing the marker again', async () => {
    setCompleted.mockRejectedValueOnce(new Error('storage write failed'))
    let imports = 0
    let completions = 0
    const root = mountMigration({
      onImport: () => {
        imports += 1
      },
      onComplete: () => {
        completions += 1
      },
    })
    await click(root, 'migration-continue')
    await click(root, 'migration-import-link')
    expect(imports).toBe(1)
    expect(completions).toBe(0)
    expect(setCompleted).toHaveBeenCalledTimes(1)
  })

  it('Retry writes the marker again and reaches the done state', async () => {
    vi.useFakeTimers()
    setCompleted
      .mockRejectedValueOnce(new Error('storage write failed'))
      .mockResolvedValueOnce(undefined)
    const root = mountMigration()
    await click(root, 'migration-continue')
    expect(
      root.querySelector('[data-testid="migration-failed-notice"]'),
    ).toBeTruthy()
    await click(root, 'migration-retry')
    expect(setCompleted).toHaveBeenCalledTimes(2)
    expect(
      root.querySelector('[data-testid="migration-done-status"]')?.textContent,
    ).toContain('Ready. Opening the glance.')
  })
})
