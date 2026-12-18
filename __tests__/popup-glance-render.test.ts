// @vitest-environment jsdom
/**
 * Render: the glance wallet card and the glance footer (DEV-632,
 * DEV-652, mockup frames 1 to 5), and the glance activity card with its
 * local-ledger and backend-stats sources (DEV-766). The balance figure
 * carries the mockup's display treatment, weight 500 with 1.05 leading
 * and -0.03em tracking, in the mono face. The copy affordance confirms
 * with the same visible polite status line the Wallet page uses, kept
 * beside the button's own label swap, and stands down after two
 * seconds. An empty wallet drops the card's buttons. The footer's
 * primary actions sit at 16px and its secondary action at 13px, the
 * mockup's button ladder. The activity card's four states stay coherent
 * with the local ledger as the votes and burned source: the loading
 * skeleton, the ready rows, the ledger-keyed empty state, and the
 * backend stats failure panel that keeps the ledger rows standing while
 * Member since renders its quiet placeholder. The glance reads the
 * ledger through `panel:getVoteLedger` and keeps the backend summary
 * only for Member since.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, nextTick, h } from 'vue'
import type { App } from 'vue'
import GlanceWalletCard from '@/components/pages/popup/GlanceWalletCard.vue'
import GlanceFooter from '@/components/pages/popup/GlanceFooter.vue'
import GlanceActivityCard from '@/components/pages/popup/GlanceActivityCard.vue'
import Glance from '@/components/pages/popup/Glance.vue'
import type { VoteLedgerEntry } from '@/entrypoints/background/stores/vote-ledger'
import type { GlanceStats } from '@/entrypoints/popup/glance'

/** The background messaging the glance and the panel read the ledger through */
const panelSend = vi.hoisted(() => vi.fn())
const walletSend = vi.hoisted(() => vi.fn())
/** The backend stats fetch the glance composes; the tests drive its outcome */
const fetchGlanceStatsMock = vi.hoisted(() => vi.fn())
const classifyStatsFailureMock = vi.hoisted(() =>
  vi.fn((error: unknown) => (error instanceof TypeError ? 'offline' : 'error')),
)

vi.mock('@/entrypoints/background/messaging', () => ({
  walletMessaging: { sendMessage: walletSend },
  panelMessaging: { sendMessage: panelSend },
}))

vi.mock('@/entrypoints/background/stores/instance', () => ({
  instanceStore: {
    getInstanceId: vi.fn(async () => 'instance-id'),
    getAuthorizationHeader: vi.fn(async () => ''),
    getRegisterStatus: vi.fn(async () => false),
    setAuthorizationHeader: vi.fn(async () => undefined),
    instanceIdStorageItem: { watch: vi.fn(() => () => {}) },
    registeredStorageItem: { watch: vi.fn(() => () => {}) },
  },
}))

vi.mock('@/entrypoints/background/stores/wallet', () => ({
  walletStore: {
    getBackupConfirmed: vi.fn(async () => true),
    backupConfirmedStorageItem: { watch: vi.fn(() => () => {}) },
  },
}))

vi.mock('@/entrypoints/background/modules/instance', () => ({
  InstanceTools: { parseAuthenticateHeader: vi.fn(() => null) },
}))

vi.mock('@/entrypoints/background/modules/wallet', () => ({
  WalletTools: { signMessage: vi.fn(() => 'signature') },
}))

vi.mock('@/entrypoints/popup/glance-stats', () => ({
  fetchGlanceStats: fetchGlanceStatsMock,
  classifyStatsFailure: classifyStatsFailureMock,
}))

/** The characterization address from the BIP44 vectors */
const ADDRESS = 'lotus_16PSJQrF8xbn6NmvRVM9sD12HvsyuQjLQNkQN6UG1'
/** A funded wallet's total satoshis: 12,480 XPI */
const TOTAL = '12480000000'

/** The backend summary shape the glance only reads firstSeen from */
const BACKEND_SUMMARY: GlanceStats = {
  firstSeen: '2026-12-12T12:00:00Z',
  lastSeen: '2026-12-12T12:00:00Z',
  scriptPayload: 'cd'.repeat(20),
  totalSats: '0',
  totalVotes: 0,
}

/** Two local ledger votes: 100 and 200 XPI, 300 XPI burned in total */
const LOCAL_ENTRIES: VoteLedgerEntry[] = [
  {
    postId: 'post-1',
    profileId: 'wren',
    direction: 'positive',
    amountSats: 100_000_000,
    targetExcerpt: 'The news bulletin goes to every new wallet.',
    timestamp: '2026-12-12T00:00:00.000Z',
    txid: 'aa'.repeat(32),
  },
  {
    postId: 'post-2',
    profileId: 'birch',
    direction: 'negative',
    amountSats: 200_000_000,
    targetExcerpt: 'A second voted post.',
    timestamp: '2026-12-12T01:00:00.000Z',
    txid: 'bb'.repeat(32),
  },
]

/** The clipboard write the copy affordance goes through */
const writeText = vi.fn(async () => undefined)

/** The mounted apps, unmounted in afterEach so no timer outlives a test */
const mountedApps: Array<App> = []

/** Mount one component into the document, return its root element */
function mount(
  component: unknown,
  props: Record<string, unknown> = {},
): HTMLElement {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({
    render: () => h(component as never, props as never),
  })
  app.mount(root)
  mountedApps.push(app)
  return root
}

/** Let the async copy handler and the renders settle */
async function settle(): Promise<void> {
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

/** The activity card's key/value rows, keyed by term */
function keyValueRows(root: HTMLElement): Record<string, string> {
  const rows: Record<string, string> = {}
  for (const row of root.querySelectorAll('dl > div')) {
    const term = row.querySelector('dt')?.textContent?.trim() ?? ''
    const value = row.querySelector('dd')?.textContent?.trim() ?? ''
    rows[term] = value
  }
  return rows
}

beforeEach(() => {
  writeText.mockClear()
  panelSend.mockReset()
  panelSend.mockResolvedValue([])
  walletSend.mockReset()
  walletSend.mockResolvedValue(undefined)
  fetchGlanceStatsMock.mockReset()
  fetchGlanceStatsMock.mockResolvedValue([BACKEND_SUMMARY])
  classifyStatsFailureMock.mockClear()
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  })
})

afterEach(() => {
  mountedApps.splice(0).forEach(app => app.unmount())
  document.body.innerHTML = ''
})

describe('the glance wallet card (frames 1-5)', () => {
  it('sets the balance figure at weight 500, 1.05 leading, -0.03em tracking', () => {
    const root = mount(GlanceWalletCard, {
      address: ADDRESS,
      totalBalance: TOTAL,
      empty: false,
    })
    const figure = root.querySelector('[data-numeric]') as HTMLElement
    expect(figure.textContent?.trim()).toBe('12,480')
    expect(figure.className).toContain('font-mono')
    expect(figure.className).toContain('font-medium')
    expect(figure.className).toContain('leading-[1.05]')
    expect(figure.className).toContain('tracking-[-0.03em]')
    expect(figure.className).toContain('tabular-nums')
  })

  it('confirms a copy with the visible polite line beside the label swap', async () => {
    vi.useFakeTimers()
    try {
      const root = mount(GlanceWalletCard, {
        address: ADDRESS,
        totalBalance: TOTAL,
        empty: false,
      })
      // no confirmation stands before a copy
      expect(
        root.querySelector('[data-testid="glance-address-copied"]'),
      ).toBeNull()

      const button = root.querySelector(
        'button[aria-label="Copy wallet address"]',
      ) as HTMLButtonElement
      button.click()
      await settle()

      // the full address was copied, and the confirmation is a visible
      // polite line under the address row, not an aria-only swap
      expect(writeText).toHaveBeenCalledWith(ADDRESS)
      const confirmation = root.querySelector(
        '[data-testid="glance-address-copied"]',
      )
      expect(confirmation?.textContent).toContain('Address copied.')
      expect(confirmation?.getAttribute('role')).toBe('status')
      expect(confirmation?.getAttribute('aria-live')).toBe('polite')
      // the button's own announcement still swaps
      expect(button.getAttribute('aria-label')).toBe('Address copied')

      // the line stands down after two seconds
      vi.advanceTimersByTime(2000)
      await nextTick()
      expect(
        root.querySelector('[data-testid="glance-address-copied"]'),
      ).toBeNull()
      expect(button.getAttribute('aria-label')).toBe('Copy wallet address')
    } finally {
      vi.useRealTimers()
    }
  })

  it('drops the Receive and Give buttons from an empty wallet', () => {
    const root = mount(GlanceWalletCard, {
      address: ADDRESS,
      totalBalance: '0',
      empty: true,
    })
    expect(root.textContent).toContain('0')
    expect(root.querySelectorAll('button')).toHaveLength(1)
    expect(
      root.querySelector('button[aria-label="Copy wallet address"]'),
    ).toBeTruthy()
  })
})

describe('the glance footer', () => {
  it('keeps the workspace action at the primary size', () => {
    const root = mount(GlanceFooter, { empty: false, price: '100' })
    const open = [...root.querySelectorAll('button')].find(button =>
      (button.textContent ?? '').includes('Open workspace'),
    ) as HTMLButtonElement
    expect(open).toBeTruthy()
    expect(open.className).toContain('text-[16px]')
    expect(root.textContent).toContain('100 XPI per vote')
  })

  it('sizes the empty wallet swap: Receive primary, Give secondary', () => {
    const root = mount(GlanceFooter, { empty: true, price: '100' })
    const buttons = [...root.querySelectorAll('button')]
    expect(buttons).toHaveLength(2)
    const receive = buttons[0] as HTMLButtonElement
    const give = buttons[1] as HTMLButtonElement
    expect(receive.textContent?.trim()).toBe('Receive')
    expect(receive.className).toContain('text-[16px]')
    expect(give.textContent?.trim()).toBe('Give')
    expect(give.className).toContain('text-[13px]')
  })

  it('sends only the Change in workspace link to the Curation deep link', () => {
    const routes: Array<string | undefined> = []
    const root = mount(GlanceFooter, {
      empty: false,
      price: '100',
      onOpenWorkspace: (route?: string) => routes.push(route),
    })
    const primary = [...root.querySelectorAll('button')].find(
      button => button.textContent?.trim() === 'Open workspace',
    ) as HTMLButtonElement
    primary.click()
    const change = root.querySelector(
      'a[href="#workspace"]',
    ) as HTMLAnchorElement
    expect(change.textContent?.trim()).toBe('Change in workspace')
    change.click()
    expect(routes).toEqual(['default', 'curation'])

    const emptyRoot = mount(GlanceFooter, {
      empty: true,
      price: '100',
      onOpenWorkspace: (route?: string) => routes.push(route),
    })
    const emptyLink = emptyRoot.querySelector(
      'a[href="#workspace"]',
    ) as HTMLAnchorElement
    expect(emptyLink.textContent?.trim()).toBe('Open workspace')
    emptyLink.click()
    expect(routes).toEqual(['default', 'curation', 'default'])
  })
})

/** The Member since date the ready backend summary renders */
const MEMBER_SINCE = new Date(BACKEND_SUMMARY.firstSeen).toLocaleDateString(
  'en-US',
  { year: 'numeric', month: 'short', day: 'numeric' },
)

describe('the glance activity card states', () => {
  it('renders the loading skeleton while either source is still pending', () => {
    for (const scenario of [
      { status: 'loading' as const, stats: null, entries: null },
      { status: 'ready' as const, stats: BACKEND_SUMMARY, entries: null },
    ]) {
      const root = mount(GlanceActivityCard, scenario)
      expect(root.querySelectorAll('.animate-pulse')).toHaveLength(3)
      expect(root.querySelector('dl')).toBeNull()
      expect(root.textContent).not.toContain('No votes yet.')
      expect(root.textContent).not.toContain('Stats unavailable')
    }
  })

  it('renders the ledger totals even when the backend summary answers zero', () => {
    const root = mount(GlanceActivityCard, {
      status: 'ready',
      stats: { ...BACKEND_SUMMARY, totalSats: '0', totalVotes: 0 },
      entries: LOCAL_ENTRIES,
    })
    const rows = keyValueRows(root)
    expect(rows['Votes cast']).toBe('2')
    expect(rows['Lotus burned']).toBe('300 XPI')
    expect(rows['Member since']).toBe(MEMBER_SINCE)
    expect(root.textContent).not.toContain('No votes yet.')
    expect(root.textContent).not.toContain('Stats unavailable')
  })

  it('keys the empty state on the ledger, not on the backend stats', () => {
    const root = mount(GlanceActivityCard, {
      status: 'ready',
      stats: { ...BACKEND_SUMMARY, totalSats: '800000000', totalVotes: 8 },
      entries: [],
    })
    expect(root.textContent).toContain('No votes yet.')
    expect(root.querySelector('dl')).toBeNull()
  })

  it('keeps the ledger rows standing offline and quiets Member since', () => {
    const root = mount(GlanceActivityCard, {
      status: 'offline',
      stats: BACKEND_SUMMARY,
      entries: LOCAL_ENTRIES,
    })
    const rows = keyValueRows(root)
    expect(rows['Votes cast']).toBe('2')
    expect(rows['Lotus burned']).toBe('300 XPI')
    expect(rows['Member since']).toBe('Unavailable')
    expect(rows['Member since']).not.toBe('Not yet')
    expect(root.textContent).toContain('Stats unavailable')
    expect(root.textContent).toContain('Retry')
  })

  it('keeps the ledger rows standing on a stats error, quiets Member since, and emits retry', async () => {
    let retries = 0
    const root = mount(GlanceActivityCard, {
      status: 'error',
      stats: BACKEND_SUMMARY,
      entries: LOCAL_ENTRIES,
      onRetry: () => {
        retries += 1
      },
    })
    const rows = keyValueRows(root)
    expect(rows['Votes cast']).toBe('2')
    expect(rows['Lotus burned']).toBe('300 XPI')
    expect(rows['Member since']).toBe('Unavailable')
    expect(rows['Member since']).not.toBe('Not yet')
    const retry = [...root.querySelectorAll('button')].find(
      button => button.textContent?.trim() === 'Retry',
    ) as HTMLButtonElement
    expect(retry).toBeTruthy()
    retry.click()
    await nextTick()
    expect(retries).toBe(1)
  })

  it('keeps the ledger-keyed empty state beside the stats failure panel', () => {
    const root = mount(GlanceActivityCard, {
      status: 'offline',
      stats: null,
      entries: [],
    })
    expect(root.textContent).toContain('No votes yet.')
    expect(root.textContent).toContain('Stats unavailable')
    expect(root.textContent).toContain('Retry')
  })
})

describe('the glance reads the local ledger through the background', () => {
  it('shows the local ledger totals with an unregistered wallet despite zero backend stats', async () => {
    panelSend.mockResolvedValue(LOCAL_ENTRIES)
    fetchGlanceStatsMock.mockResolvedValue([BACKEND_SUMMARY])
    const root = mount(Glance, {
      address: ADDRESS,
      balance: { total: '0', spendable: '0' },
      scriptPayload: 'cd'.repeat(20),
    })
    await vi.waitFor(() => {
      expect(root.textContent).toContain('Votes cast')
    })
    expect(panelSend).toHaveBeenCalledWith('panel:getVoteLedger', undefined)
    expect(root.textContent).toContain('Not registered')
    const rows = keyValueRows(root)
    expect(rows['Votes cast']).toBe('2')
    expect(rows['Lotus burned']).toBe('300 XPI')
    expect(rows['Member since']).toBe(MEMBER_SINCE)
    expect(root.textContent).not.toContain('No votes yet.')
    expect(root.textContent).not.toContain('Stats unavailable')
  })

  it('renders Member since as Not yet when the summary array is empty', async () => {
    panelSend.mockResolvedValue(LOCAL_ENTRIES)
    fetchGlanceStatsMock.mockResolvedValue([])
    const root = mount(Glance, {
      address: ADDRESS,
      balance: { total: '0', spendable: '0' },
      scriptPayload: 'cd'.repeat(20),
    })
    await vi.waitFor(() => {
      expect(root.textContent).toContain('Votes cast')
    })
    const rows = keyValueRows(root)
    expect(rows['Votes cast']).toBe('2')
    expect(rows['Member since']).toBe('Not yet')
    expect(rows['Member since']).not.toBe('Unavailable')
    expect(root.textContent).not.toContain('Stats unavailable')
  })

  it('shows the offline quiet Member since with a coherent offline notice while ledger totals stand', async () => {
    panelSend.mockResolvedValue(LOCAL_ENTRIES)
    fetchGlanceStatsMock.mockRejectedValue(new TypeError('fetch failed'))
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined)
    try {
      const root = mount(Glance, {
        address: ADDRESS,
        balance: { total: '0', spendable: '0' },
        scriptPayload: 'cd'.repeat(20),
      })
      await vi.waitFor(() => {
        expect(root.textContent).toContain('Stats unavailable')
      })
      const rows = keyValueRows(root)
      expect(rows['Votes cast']).toBe('2')
      expect(rows['Lotus burned']).toBe('300 XPI')
      expect(rows['Member since']).toBe('Unavailable')
      expect(rows['Member since']).not.toBe('Not yet')
      expect(root.textContent).toContain(
        'Showing your last known balance. Member since has not synced.',
      )
      expect(root.textContent).toContain('Retry')
    } finally {
      consoleError.mockRestore()
    }
  })

  it('retries the backend stats from the failure panel and restores Member since', async () => {
    panelSend.mockResolvedValue(LOCAL_ENTRIES)
    fetchGlanceStatsMock.mockRejectedValueOnce(new TypeError('fetch failed'))
    fetchGlanceStatsMock.mockResolvedValueOnce([BACKEND_SUMMARY])
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined)
    try {
      const root = mount(Glance, {
        address: ADDRESS,
        balance: { total: '0', spendable: '0' },
        scriptPayload: 'cd'.repeat(20),
      })
      await vi.waitFor(() => {
        expect(root.textContent).toContain('Stats unavailable')
      })
      expect(keyValueRows(root)['Votes cast']).toBe('2')
      const retry = [...root.querySelectorAll('button')].find(
        button => button.textContent?.trim() === 'Retry',
      ) as HTMLButtonElement
      expect(retry).toBeTruthy()
      retry.click()
      await vi.waitFor(() => {
        expect(keyValueRows(root)['Member since']).toBe(MEMBER_SINCE)
      })
      expect(fetchGlanceStatsMock).toHaveBeenCalledTimes(2)
    } finally {
      consoleError.mockRestore()
    }
  })
})
