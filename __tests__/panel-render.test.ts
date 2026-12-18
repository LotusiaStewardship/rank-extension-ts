// @vitest-environment jsdom
/**
 * Render: the panel pages (DEV-631), the shell's notice band (DEV-648),
 * and the composed 58/42 shell chrome (DEV-650).
 *
 * The Overview gate mounts the page once per contract state and proves the
 * state's expression renders: the region panel for loading, empty, error,
 * and offline, offline beside the notice frame 21 draws; the cached rows
 * under the last-sync note for stale; and the ready rows with the revealed
 * aggregate on each row the user's own vote created. The ledger row link
 * gate pins each row's link to the voted post on X: the id-based href, the
 * new-tab target and rel, the content-derived accessible name, and no
 * nested interactive content. The unregistered and
 * low-balance notices belong to the shell, so the band gate mounts the
 * panel itself and proves each notice stands in the band above the nav on
 * the shell's own reads, clears when its condition clears, and stays quiet
 * while both hold. The chrome gate mounts the panel and pins the mockup's
 * composition: the 58px topbar with the wordmark lockup, the net dot with
 * its mono Mainnet label, and the stacked mono account block; the 42px
 * equal-width nav with the 2px underline on the active page; the page
 * region carrying the dense scope under the fixed chrome; and no footer
 * band. The Settings gate pins the restore action's
 * disabled-until-valid rule and the About version; the Curation gate pins
 * the sub-fields' dependency on the hide toggle, the ratio sub-field's
 * dependency on the positive-vote exemption switch, and the Saved flash.
 * The ready gate also pins the merged ledger's render (DEV-660): one row
 * per post, reading the re-cast's latest values. The DEV-651 anatomy gate
 * pins the mockup's type and framing where the pages carry it: the serif
 * 26px/500 page titles, the Overview stats as the joined hairline grid
 * (not LStat cards), the verb chips' 9% tinted fills, the curly-quoted
 * ledger target with its mono handle and mono aggregate line, the mono
 * 13px wallet hero figure, the ink-inversion presets and switches, the
 * Settings ruled sections with their mono uppercase heads and the Opt out
 * link, and the state panels' raised Retry buttons. The Wallet page's
 * consolidation gate (DEV-658) pins the failed defrag surfacing as the
 * friendly DEV-646 line with the raw reason under Details, and the empty
 * success line standing only for the genuine no-outputs case. No copy may
 * carry an em dash.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick, ref, shallowRef } from 'vue'
import type { App } from 'vue'
import { SURFACE_STATES } from '@lotusia/ui'
import type { VoteLedgerEntry } from '@/entrypoints/background/stores/vote-ledger'
import Panel, { parsePanelHash } from '@/components/layouts/Panel.vue'
import OverviewPage from '@/components/pages/panel/OverviewPage.vue'
import WalletPage from '@/components/pages/panel/WalletPage.vue'
import CurationPage from '@/components/pages/panel/CurationPage.vue'
import SettingsPage from '@/components/pages/panel/SettingsPage.vue'
import { PANEL_MIGRATION_GATE_COPY } from '@/components/pages/panel/panel-migration-gate'
import {
  aggregateLine,
  formatDateShort,
  formatDateShortWithTime,
  shortAddress,
} from '@/components/pages/panel/panel-format'

/** A twelve-word phrase the mocked wallet module accepts */
const VALID_PHRASE =
  'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu'

/** The characterization address from the BIP44 vectors */
const MAINNET_ADDRESS = 'lotus_16PSJQrF8xbn6NmvRVM9sD12HvsyuQjLQNkQN6UG1'

/** The mocked settings' stored values, rewritten by the pages' saves */
const testStore = vi.hoisted(() => {
  const settingsValues: Record<string, string> = {
    voteAmount: '100',
    autoBlurPosts: 'true',
    autoHideProfiles: 'false',
    autoHideThreshold: '-5000',
    autoHidePositiveVoteToggle: 'true',
    autoHidePositiveVoteThreshold: '50',
    autoHideIfDownvoted: 'true',
  }
  const walletState = {
    seedPhrase: '',
    xPrivkey: '',
    signingKey: '',
    // jsdom cannot raster the QR's canvas, so the render fixtures carry no
    // address and the QR branch stays unmounted; the hero and forms assert.
    address: '',
    scriptPayload: 'payload-20-bytes',
    scriptHex: '00',
    utxos: '[["k",{"value":"100"}]]',
    balance: { total: '12480000000', spendable: '12480000000' },
    tipHeight: 100,
    tipHash: 'tip',
  }
  return { settingsValues, walletState }
})

const walletSend = vi.hoisted(() => vi.fn())
const instanceSend = vi.hoisted(() => vi.fn())
const panelSend = vi.hoisted(() => vi.fn())
const migrationNeedsMigration = vi.hoisted(() => vi.fn(async () => false))
const migrationWatcher = vi.hoisted(() => ({
  completed: null as ((value: unknown) => void) | null,
}))

/** The storage watchers the shell attaches, fired by the tests to move the stores */
const storeWatchers = vi.hoisted(() => ({
  balance: null as ((value: unknown) => void) | null,
  registered: null as ((value: unknown) => void) | null,
  voteAmount: null as ((value: unknown) => void) | null,
}))

vi.mock('@/entrypoints/background/messaging', () => ({
  walletMessaging: { sendMessage: walletSend },
  instanceMessaging: { sendMessage: instanceSend },
  panelMessaging: { sendMessage: panelSend },
}))

vi.mock('@/entrypoints/background/stores/migration', () => ({
  migrationStore: {
    needsMigration: migrationNeedsMigration,
    completedStorageItem: {
      watch: vi.fn((cb: (value: unknown) => void) => {
        migrationWatcher.completed = cb
        return () => {}
      }),
    },
  },
}))

vi.mock('@/entrypoints/background/stores/instance', () => ({
  instanceStore: {
    getInstance: vi.fn(async () => ({
      registered: true,
      createdAt: '2026-01-05T00:00:00.000Z',
      instanceId: 'id',
    })),
    getRegisterStatus: vi.fn(async () => true),
    getInstanceId: vi.fn(async () => 'instance-id'),
    registeredStorageItem: {
      watch: vi.fn((cb: (value: unknown) => void) => {
        storeWatchers.registered = cb
        return () => {}
      }),
    },
  },
}))

vi.mock('@/entrypoints/background/stores/settings', () => {
  const setting = (name: string) => ({
    getValue: async () => ({
      name,
      type: 'input',
      value: testStore.settingsValues[name]!,
    }),
    setValue: async (next: { name: string; value: string }) => {
      testStore.settingsValues[next.name] = next.value
    },
    watch: vi.fn((cb: (value: unknown) => void) => {
      storeWatchers.voteAmount = cb
      return () => {}
    }),
  })
  return {
    DefaultExtensionSettings: {
      voteAmount: { name: 'voteAmount', type: 'input', value: '100' },
      autoBlurPosts: { name: 'autoBlurPosts', type: 'toggle', value: 'true' },
      autoHideProfiles: {
        name: 'autoHideProfiles',
        type: 'toggle',
        value: 'true',
        subSettings: ['autoHideThreshold'],
      },
      autoHideThreshold: {
        name: 'autoHideThreshold',
        type: 'input',
        value: '-5000',
      },
      autoHidePositiveVoteToggle: {
        name: 'autoHidePositiveVoteToggle',
        type: 'toggle',
        value: 'true',
      },
      autoHidePositiveVoteThreshold: {
        name: 'autoHidePositiveVoteThreshold',
        type: 'slider',
        value: '50',
      },
      autoHideIfDownvoted: {
        name: 'autoHideIfDownvoted',
        type: 'toggle',
        value: 'true',
      },
    },
    settingsStore: {
      getVoteAmountSatoshis: vi.fn(async () => '100000000'),
      voteAmountStorageItem: setting('voteAmount'),
      autoBlurPostsStorageItem: setting('autoBlurPosts'),
      autoHideProfilesStorageItem: setting('autoHideProfiles'),
      autoHideThresholdStorageItem: setting('autoHideThreshold'),
      autoHidePositiveVoteToggleStorageItem: setting(
        'autoHidePositiveVoteToggle',
      ),
      autoHidePositiveVoteThresholdStorageItem: setting(
        'autoHidePositiveVoteThreshold',
      ),
      autoHideIfDownvotedStorageItem: setting('autoHideIfDownvoted'),
    },
  }
})

vi.mock('@/entrypoints/background/modules/wallet', () => ({
  WalletTools: {
    isValidAddress: vi.fn(() => true),
    signMessage: vi.fn(() => 'signature'),
  },
  WalletBuilder: {
    isValidSeedPhrase: vi.fn((phrase: string) => phrase === VALID_PHRASE),
  },
}))

vi.mock('qrcode-vue3', () => ({
  default: {
    name: 'QRCodeStub',
    setup: () => () => h('div', { 'data-testid': 'wallet-qr-stub' }),
  },
}))

vi.mock('@/entrypoints/background/stores/wallet', () => ({
  walletStore: {
    balanceStorageItem: {
      watch: vi.fn((cb: (value: unknown) => void) => {
        storeWatchers.balance = cb
        return () => {}
      }),
    },
  },
}))

/** One ledger entry, the user's own vote */
function entry(overrides: Partial<VoteLedgerEntry> = {}): VoteLedgerEntry {
  return {
    postId: 'post-1',
    profileId: 'wren',
    direction: 'positive',
    amountSats: 100_000_000,
    targetExcerpt: 'The news bulletin goes to every new wallet.',
    timestamp: '2026-12-12T00:00:00.000Z',
    txid: 'aa'.repeat(32),
    ...overrides,
  }
}

/** The refs the shell provides, preloaded per scenario */
function shellProvides(entries: VoteLedgerEntry[]) {
  return {
    'vote-ledger-entries': ref<VoteLedgerEntry[]>(entries),
    'panel-wallet-state': shallowRef({ ...testStore.walletState }),
    'panel-refresh-wallet': async () => {},
  }
}

/** The mounted apps, unmounted in afterEach so no pending work outlives a test */
const mountedApps: Array<App> = []

/** Mount one page into the document with the shell provides, return its root */
async function mountPage(
  component: unknown,
  provides: Record<string, unknown>,
): Promise<HTMLElement> {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const app = createApp(component as never)
  for (const [key, value] of Object.entries(provides)) {
    app.provide(key, value)
  }
  app.mount(el)
  mountedApps.push(app)
  return el
}

/** The fetch stub answers: one entry per queued response */
function stubFetch(responses: Array<() => Promise<unknown>>): void {
  let call = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(() => {
      const answer = responses[Math.min(call, responses.length - 1)]!
      call += 1
      return answer()
    }),
  )
}

const fetchOk = (body: unknown) => async () => ({
  ok: true,
  status: 200,
  json: async () => body,
})
const fetchApiError = async () => ({ ok: false, status: 500 })
const fetchNetworkError = async () => {
  throw new TypeError('network down')
}

beforeEach(() => {
  walletSend.mockReset()
  instanceSend.mockReset()
  panelSend.mockReset()
  migrationNeedsMigration.mockReset()
  migrationNeedsMigration.mockResolvedValue(false)
  migrationWatcher.completed = null
  panelSend.mockResolvedValue([])
  storeWatchers.balance = null
  storeWatchers.registered = null
  storeWatchers.voteAmount = null
  walletSend.mockImplementation(async (type: string) => {
    if (type === 'popup:loadWalletState') {
      return { ...testStore.walletState }
    }
    if (type === 'popup:needsUtxoConsolidation') {
      return false
    }
    return undefined
  })
  ;(globalThis as unknown as Record<string, unknown>).browser = {
    runtime: { getManifest: () => ({ version: '2.0.0' }) },
  }
})

afterEach(() => {
  while (mountedApps.length > 0) {
    mountedApps.pop()?.unmount()
  }
  vi.unstubAllGlobals()
  window.history.replaceState({}, '', '/')
  document.body.innerHTML = ''
})

/** The seven-state gate: each contract state renders its own expression */
describe('OverviewPage renders every contract state', () => {
  for (const state of SURFACE_STATES) {
    it(`renders ${state}`, async () => {
      let el: HTMLElement
      if (state === 'loading') {
        // The instance read never settles, so loading stands
        vi.mocked(
          (await import('@/entrypoints/background/stores/instance'))
            .instanceStore.getInstance,
        ).mockImplementationOnce(() => new Promise(() => {}))
        stubFetch([])
        el = await mountPage(OverviewPage, shellProvides([entry()]))
        await vi.waitFor(() => {
          expect(el.querySelector('[data-state="loading"]')).toBeTruthy()
        })
        expect(el.textContent).toContain('Loading your ledger.')
      } else if (state === 'empty') {
        stubFetch([])
        el = await mountPage(OverviewPage, shellProvides([]))
        await vi.waitFor(() => {
          expect(el.querySelector('[data-state="empty"]')).toBeTruthy()
        })
        expect(el.textContent).toContain('No votes yet.')
        expect(el.textContent).toContain('0 cast')
      } else if (state === 'error') {
        stubFetch([fetchApiError])
        el = await mountPage(OverviewPage, shellProvides([entry()]))
        await vi.waitFor(() => {
          expect(el.querySelector('[data-state="error"]')).toBeTruthy()
        })
        expect(el.textContent).toContain('Aggregates failed to load.')
      } else if (state === 'offline') {
        stubFetch([fetchNetworkError])
        el = await mountPage(OverviewPage, shellProvides([entry()]))
        await vi.waitFor(() => {
          expect(el.querySelector('[data-state="offline"]')).toBeTruthy()
        })
        expect(el.textContent).toContain('Votes not updated.')
        expect(el.textContent).toContain('Retry')
        // The retry action carries the default raised treatment (DEV-651)
        const retry = Array.from(el.querySelectorAll('button')).find(
          button => button.textContent!.trim() === 'Retry',
        )
        expect(retry!.className).toContain('bg-surface-raised')
        // The offline notice frame 21 draws beside the standing figures
        expect(el.textContent).toContain(
          'Showing the figures from your last sync.',
        )
      } else if (state === 'stale') {
        // One row refreshes, the next fails at the API: cache stands, note shows
        stubFetch([
          fetchOk({ votesPositive: 24, votesNegative: 3 }),
          fetchApiError,
        ])
        el = await mountPage(
          OverviewPage,
          shellProvides([
            entry({ txid: 'aa'.repeat(32) }),
            entry({ txid: 'bb'.repeat(32), direction: 'negative' }),
          ]),
        )
        await vi.waitFor(() => {
          expect(
            el.querySelectorAll('[data-testid="ledger-row"]'),
          ).toHaveLength(2)
        })
        expect(el.textContent).toContain('From your last sync')
        expect(el.textContent).toContain(
          'Revealed sentiment on this post: 89% positive \u00b7 24 Endorse, 3 Flag',
        )
        expect(el.textContent).toContain('Aggregate unavailable.')
      } else if (state === 'unauthenticated') {
        vi.mocked(
          (await import('@/entrypoints/background/stores/instance'))
            .instanceStore.getInstance,
        ).mockImplementationOnce(async () => ({
          registered: false,
          createdAt: '',
          instanceId: 'id',
          runtimeId: 'runtime',
          startTime: '',
          nonce: 0,
          authorizationHeader: '',
        }))
        stubFetch([])
        el = await mountPage(OverviewPage, shellProvides([]))
        await vi.waitFor(() => {
          expect(el.querySelector('[data-state="empty"]')).toBeTruthy()
        })
        // The unregistered notice stands in the shell's band, not the page
        expect(el.textContent).not.toContain(
          'Register to join the news bulletin, engagement rewards, and the onboarding fund.',
        )
      } else {
        // insufficient-funds: the spendable balance sits below the vote amount
        const provides = shellProvides([])
        const wallet = provides['panel-wallet-state'] as { value: unknown }
        wallet.value = {
          ...testStore.walletState,
          balance: { total: '50000000', spendable: '50000000' },
        }
        stubFetch([])
        el = await mountPage(OverviewPage, provides)
        await vi.waitFor(() => {
          expect(el.querySelector('[data-state="empty"]')).toBeTruthy()
        })
        // The low-balance notice stands in the shell's band, not the page
        expect(el.textContent).not.toContain('Receive Lotus to vote again.')
      }
      // The house rule, checked on every state's render
      expect(el.textContent).not.toContain('\u2014')
    })
  }

  it('fetches each row aggregate with the wallet script payload', async () => {
    const fetchMock = vi.fn(fetchOk({ votesPositive: 1, votesNegative: 0 }))
    vi.stubGlobal('fetch', fetchMock)
    const el = await mountPage(OverviewPage, shellProvides([entry()]))
    await vi.waitFor(() => {
      expect(el.querySelectorAll('[data-testid="ledger-row"]')).toHaveLength(1)
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const url = (fetchMock.mock.calls[0] as unknown as [string])[0]!
    expect(url).toContain('/twitter/wren/post-1')
    expect(url).toContain('scriptPayload=payload-20-bytes')
  })
})

describe('OverviewPage renders ready', () => {
  it('renders the rows with the revealed aggregate and the own totals', async () => {
    stubFetch([fetchOk({ votesPositive: 24, votesNegative: 3 })])
    const el = await mountPage(OverviewPage, shellProvides([entry()]))
    await vi.waitFor(() => {
      expect(el.querySelectorAll('[data-testid="ledger-row"]')).toHaveLength(1)
    })
    expect(el.querySelector('[data-state]')).toBeNull()
    expect(el.textContent).toContain('Endorse')
    expect(el.textContent).toContain(
      'Revealed sentiment on this post: 89% positive \u00b7 24 Endorse, 3 Flag',
    )
    expect(el.textContent).toContain('@wren')
    expect(el.textContent).not.toContain('Not yet')
    expect(el.querySelector('[data-testid="member-since-register"]')).toBeNull()
    // The same formatter and locale the page uses, so the assertion is timezone-proof
    const memberSince = new Date('2026-01-05T00:00:00.000Z').toLocaleDateString(
      'en-US',
      { month: 'short', day: 'numeric', year: 'numeric' },
    )
    expect(el.textContent).toContain(memberSince)
    expect(el.textContent).toContain('100 XPI')
    // DEV-651 anatomy: the serif 26px/500 page title, the stats as the
    // mockup's joined hairline grid (four raised cells in one bordered
    // tile, mono values), and the endorse chip's 9% tinted fill
    const title = el.querySelector('h1')!
    expect(title.className).toContain('font-serif')
    expect(title.className).toContain('text-[26px]')
    expect(title.className).toContain('font-medium')
    const stats = el.querySelector('[data-testid="overview-stats"]')!
    expect(stats.className).toContain('gap-px')
    expect(stats.className).toContain('bg-border')
    expect(stats.className).toContain('rounded-lg')
    const cells = el.querySelectorAll('[data-testid="overview-stat"]')
    expect(cells).toHaveLength(4)
    const balanceValue = cells[0]!.querySelector('[data-numeric]')!
    expect(balanceValue.textContent).toContain('12,480')
    expect(balanceValue.className).toContain('font-mono')
    expect(balanceValue.className).toContain('font-medium')
    expect(cells[2]!.textContent).toContain('Lotus burned')
    const verb = el.querySelector('[data-testid="ledger-row-verb"]')!
    expect(verb.className).toContain('bg-success/[0.09]')
    expect(verb.className).toContain('text-success')
    // The aggregate line is mono
    expect(
      el
        .querySelector('[data-testid="ledger-row-aggregate"]')!
        .className,
    ).toContain('font-mono')
    expect(el.textContent).not.toContain('\u2014')
  })

  it('shows a quiet dash with a registration link in the Member since tile while unregistered', async () => {
    vi.mocked(
      (await import('@/entrypoints/background/stores/instance')).instanceStore
        .getInstance,
    ).mockImplementationOnce(async () => ({
      registered: false,
      createdAt: '',
      instanceId: 'id',
      runtimeId: 'runtime',
      startTime: '',
      nonce: 0,
      authorizationHeader: '',
    }))
    stubFetch([])
    const el = await mountPage(
      OverviewPage,
      shellProvides([]),
    )
    await vi.waitFor(() => {
      expect(
        el.querySelector('[data-testid="member-since-register"]'),
      ).toBeTruthy()
    })
    const cells = el.querySelectorAll('[data-testid="overview-stat"]')
    expect(cells).toHaveLength(4)
    const memberSince = cells[3]!.textContent!.replace(/\s+/g, ' ').trim()
    expect(memberSince).toContain('Member since')
    expect(memberSince).toContain('-')
    expect(memberSince).toContain('Register in Settings')
    expect(memberSince).not.toContain('Not yet')
    const dash = el.querySelector('[data-testid="member-since-dash"]')!
    expect(dash.textContent).toBe('-')
    expect(dash.className).toContain('font-mono')
    expect(dash.className).toContain('text-lg')
    expect(dash.className).toContain('font-medium')
    expect(dash.className).toContain('text-content-muted')
    const link = el.querySelector(
      '[data-testid="member-since-register"]',
    ) as HTMLAnchorElement
    expect(link.tagName).toBe('A')
    expect(link.getAttribute('href')).toBe('#settings')
    expect(link.textContent!.trim()).toBe('Register in Settings')
    expect(el.textContent).not.toContain('\u2014')
    expect(el.textContent).not.toContain('\u2013')
  })

  it('renders one row per post when the ledger holds a merged re-cast', async () => {
    // The store merges a re-cast in place (DEV-660): the panel sees one
    // entry per post, carrying the latest direction and amount
    const fetchMock = vi.fn(fetchOk({ votesPositive: 24, votesNegative: 3 }))
    vi.stubGlobal('fetch', fetchMock)
    const merged = entry({
      direction: 'negative',
      amountSats: 200_000_000,
      timestamp: '2026-12-12T09:00:00.000Z',
      txid: 'cc'.repeat(32),
    })
    const second = entry({ postId: 'post-2', txid: 'dd'.repeat(32) })
    const el = await mountPage(OverviewPage, shellProvides([merged, second]))
    await vi.waitFor(() => {
      expect(el.querySelectorAll('[data-testid="ledger-row"]')).toHaveLength(2)
    })
    // The merged row reads the re-cast, not the first cast, and the own
    // totals sum the two posts' latest amounts once each
    expect(el.textContent).toContain('Flag')
    expect(el.textContent).toContain('200 XPI')
    const cells = el.querySelectorAll('[data-testid="overview-stat"]')
    expect(cells[1]!.textContent).toContain('Votes cast')
    expect(cells[1]!.textContent).toContain('2')
    expect(cells[2]!.textContent).toContain('Lotus burned')
    expect(cells[2]!.textContent).toContain('300')
    // The re-cast's chip is the flag verb with its 9% tinted fill
    const flagVerb = Array.from(
      el.querySelectorAll('[data-testid="ledger-row-verb"]'),
    ).find(verb => verb.textContent!.trim() === 'Flag')
    expect(flagVerb).toBeTruthy()
    expect(flagVerb!.className).toContain('bg-danger/[0.09]')
    expect(flagVerb!.className).toContain('text-danger')
    // One aggregate request per post, never per historical cast
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const urls = fetchMock.mock.calls.map(
      call => (call as unknown as [string])[0],
    )
    expect(urls.some(url => url.includes('/twitter/wren/post-1'))).toBe(true)
    expect(urls.some(url => url.includes('/twitter/wren/post-2'))).toBe(true)
    // One row per postId, each linking to its own post
    const links = Array.from(
      el.querySelectorAll<HTMLAnchorElement>('[data-testid="ledger-row-link"]'),
    )
    expect(links).toHaveLength(2)
    expect(links.map(link => link.getAttribute('href'))).toEqual([
      'https://x.com/i/web/status/post-2',
      'https://x.com/i/web/status/post-1',
    ])
    expect(el.textContent).not.toContain('\u2014')
  })

  it('disambiguates same-day rows with the vote time of day', async () => {
    // Two distinct posts by one author cast on the same day: the row date
    // carries the vote time so the near-identical rows read apart at a glance
    const firstTime = new Date(2026, 11, 12, 14, 41)
    const secondTime = new Date(2026, 11, 12, 17, 5)
    stubFetch([
      fetchOk({ votesPositive: 3, votesNegative: 0 }),
      fetchOk({ votesPositive: 3, votesNegative: 0 }),
    ])
    const el = await mountPage(
      OverviewPage,
      shellProvides([
        entry({
          postId: 'post-1',
          profileId: 'mitsuhiko',
          targetExcerpt: 'The same words, ending with a period.',
          timestamp: firstTime.toISOString(),
          txid: 'aa'.repeat(32),
        }),
        entry({
          postId: 'post-2',
          profileId: 'mitsuhiko',
          targetExcerpt: 'The same words, ending with a question mark?',
          timestamp: secondTime.toISOString(),
          txid: 'bb'.repeat(32),
        }),
      ]),
    )
    await vi.waitFor(() => {
      expect(el.querySelectorAll('[data-testid="ledger-row"]')).toHaveLength(2)
    })
    const dates = Array.from(
      el.querySelectorAll('[data-testid="ledger-row-date"]'),
    ).map(date => date.textContent!.trim())
    // Newest first, each row carrying its own vote time; the local Date
    // construction keeps the exact clock text timezone-proof
    expect(dates).toEqual([
      formatDateShortWithTime(secondTime.toISOString()),
      formatDateShortWithTime(firstTime.toISOString()),
    ])
    expect(dates).toEqual(['Dec 12, 5:05 PM', 'Dec 12, 2:41 PM'])
    expect(dates[0]).not.toBe(dates[1])
    expect(el.textContent).not.toContain('\u2014')
    expect(el.textContent).not.toContain('\u2013')
  })
})

describe('OverviewPage ledger rows link to the post on X', () => {
  it('renders each row link with the id-based post href, the new-tab target and rel, and a content-derived accessible name', async () => {
    stubFetch([fetchOk({ votesPositive: 24, votesNegative: 3 })])
    const el = await mountPage(
      OverviewPage,
      shellProvides([
        entry({ postId: '1001', profileId: 'wren', direction: 'positive' }),
        entry({
          postId: '2002',
          profileId: 'birch',
          direction: 'negative',
          txid: 'bb'.repeat(32),
        }),
      ]),
    )
    await vi.waitFor(() => {
      expect(el.querySelectorAll('[data-testid="ledger-row"]')).toHaveLength(2)
    })
    const links = Array.from(
      el.querySelectorAll<HTMLAnchorElement>('[data-testid="ledger-row-link"]'),
    )
    expect(links).toHaveLength(2)
    // The ledger renders newest first, so the second entry's link stands first
    expect(links.map(link => link.href)).toEqual([
      'https://x.com/i/web/status/2002',
      'https://x.com/i/web/status/1001',
    ])
    for (const link of links) {
      expect(link.getAttribute('target')).toBe('_blank')
      expect(link.getAttribute('rel')).toBe('noopener noreferrer')
      // The content-derived accessible name identifies the post
      expect(link.textContent!.replace(/\s+/g, ' ').trim()).toMatch(
        /^.+ @\w+$/,
      )
      // The target line is the 13px muted line the mockup draws, and the
      // excerpt reads inside curly quotes
      expect(link.textContent).toContain('\u201c')
      expect(link.textContent).toContain('\u201d')
      expect(link.closest('p')!.className).toContain('text-[13px]')
      expect(link.closest('p')!.className).toContain('text-content-muted')
      // The handle is the mono, subtle span
      expect(link.querySelector('span')!.className).toContain('font-mono')
    }
    // The first link is the newest row, the second entry cast
    expect(links[0]!.textContent!.replace(/\s+/g, ' ').trim()).toBe(
      '\u201cThe news bulletin goes to every new wallet.\u201d @birch',
    )
  })

  it('keeps the link quiet and non-nested: no interactive descendant and no other anchors in the ledger', async () => {
    stubFetch([fetchOk({ votesPositive: 24, votesNegative: 3 })])
    const el = await mountPage(OverviewPage, shellProvides([entry()]))
    await vi.waitFor(() => {
      expect(el.querySelectorAll('[data-testid="ledger-row"]')).toHaveLength(1)
    })
    const ledger = el.querySelector('ul')!
    const links = Array.from(ledger.querySelectorAll<HTMLAnchorElement>('a'))
    // The ledger links only the user's own rows, one link each
    expect(links).toHaveLength(1)
    expect(links[0]!.hasAttribute('data-testid')).toBe(true)
    // The row keeps its content: the link carries the excerpt and handle only
    expect(
      links[0]!.querySelectorAll('a, button, input, select, textarea'),
    ).toHaveLength(0)
  })
})

describe('Panel composes the mockup 58/42 shell chrome', () => {
  it('renders the 58px topbar: the wordmark lockup, the net dot with its mono Mainnet label, and the stacked mono account block', async () => {
    stubFetch([])
    const el = await mountPage(Panel, {})
    await vi.waitFor(() => {
      expect(
        el.querySelector('[data-testid="panel-topbar"] [data-numeric]'),
      ).toBeTruthy()
    })
    const topbar = el.querySelector('[data-testid="panel-topbar"]')!
    // The chrome heights are the mockup's grid rows; jsdom cannot measure
    // layout, so the pins read the classes the rows are built from
    expect(topbar.className).toContain('h-[58px]')
    expect(topbar.className).toContain('justify-between')
    // The wordmark lockup, the markup GlanceHeader carries: the serif name
    // and the mono tail, not a new composition
    const name = topbar.querySelector('.font-serif')!
    expect(name.textContent!.trim()).toBe('Lotusia')
    const tail = topbar.querySelector('span.uppercase')!
    expect(tail.textContent!.trim()).toBe('RANK')
    expect(tail.className).toContain('font-mono')
    expect(tail.className).toContain('text-content-subtle')
    // The net dot with its mono Mainnet label
    const dot = topbar.querySelector('.bg-success')!
    expect(dot.className).toContain('rounded-full')
    const net = dot.parentElement as HTMLElement
    expect(net.textContent!.trim()).toBe('Mainnet')
    expect(net.className).toContain('font-mono')
    expect(net.className).toContain('text-content-muted')
    // The stacked mono account block: 500 tabular balance over 400 subtle
    // address, right-aligned; the fixture's total formats as 12,480 XPI
    const bal = topbar.querySelector('[data-numeric]')!
    expect(bal.textContent!.replace(/\s+/g, ' ').trim()).toBe('12,480 XPI')
    expect(bal.className).toContain('font-mono')
    expect(bal.className).toContain('font-medium')
    expect(bal.className).toContain('tabular-nums')
    const acct = bal.parentElement as HTMLElement
    expect(acct.className).toContain('grid')
    expect(acct.className).toContain('text-right')
    const adr = bal.nextElementSibling as HTMLElement
    expect(adr.className).toContain('font-mono')
    expect(adr.className).toContain('text-content-subtle')
    expect(el.textContent).not.toContain('\u2014')
  })

  it('renders the 42px equal-width nav with the 2px underline on the active page, and no footer band', async () => {
    stubFetch([])
    const el = await mountPage(Panel, {})
    await vi.waitFor(() => {
      expect(el.querySelector('[data-testid="panel-nav"]')).toBeTruthy()
    })
    const nav = el.querySelector('[data-testid="panel-nav"]')!
    expect(nav.getAttribute('aria-label')).toBe('Workspace')
    expect(nav.className).toContain('h-[42px]')
    const links = Array.from(nav.querySelectorAll('a'))
    expect(links.map(link => link.textContent!.trim())).toEqual([
      'Overview',
      'Wallet',
      'Curation',
      'Settings',
    ])
    // Equal widths: every destination carries the same flex-1 rule
    expect(links.every(link => link.className.includes('flex-1'))).toBe(true)
    // The active page underlines; the others keep the transparent rule
    const current = links.find(
      link => link.getAttribute('aria-current') === 'page',
    )!
    expect(current.textContent!.trim()).toBe('Overview')
    expect(current.className).toContain('border-b-2')
    expect(current.className).toContain('border-content')
    expect(current.className).toContain('text-content')
    for (const link of links.filter(other => other !== current)) {
      expect(link.getAttribute('aria-current')).toBeNull()
      expect(link.className).toContain('border-b-2')
      expect(link.className).toContain('border-transparent')
      expect(link.className).toContain('text-content-muted')
    }
    // The page region follows the nav and carries the dense scope the
    // published shell laid over the pages
    const main = el.querySelector('main')!
    expect(
      nav.compareDocumentPosition(main) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(main.getAttribute('data-density')).toBe('dense')
    // No footer band: the ledger count line is gone from the shell
    expect(el.querySelector('footer')).toBeNull()
    expect(el.textContent).not.toContain('Own-vote ledger')
    expect(el.textContent).not.toContain('\u2014')
  })
})

describe('Panel renders the notice band above the nav', () => {
  it('stands the unregistered notice in the band, above the nav, with its info tone', async () => {
    vi.mocked(
      (await import('@/entrypoints/background/stores/instance')).instanceStore
        .getRegisterStatus,
    ).mockResolvedValueOnce(false)
    const el = await mountPage(Panel, {})
    await vi.waitFor(() => {
      expect(el.querySelector('[data-testid="panel-notices"]')).toBeTruthy()
    })
    const band = el.querySelector('[data-testid="panel-notices"]')!
    expect(band.textContent).toContain(
      'Register to join the news bulletin, engagement rewards, and the onboarding fund.',
    )
    const notice = band.querySelector('aside')!
    expect(notice.getAttribute('aria-label')).toBe('Registration notice')
    expect(notice.className).toContain('l-inline-notice--info')
    const cta = band.querySelector('a[href="#settings"]')
    expect(cta?.textContent).toContain('Register in Settings')
    // The band is anchored above the nav, ahead of the four destinations
    const nav = el.querySelector('nav')!
    expect(
      band.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    // The page below keeps its own ledger region, empty under an empty ledger
    await vi.waitFor(() => {
      expect(el.querySelector('[data-state="empty"]')).toBeTruthy()
    })
    expect(el.textContent).not.toContain('\u2014')
  })

  it('stands the unregistered notice when the registration read fails', async () => {
    vi.mocked(
      (await import('@/entrypoints/background/stores/instance')).instanceStore
        .getRegisterStatus,
    ).mockRejectedValueOnce(new Error('store down'))
    const el = await mountPage(Panel, {})
    await vi.waitFor(() => {
      expect(el.querySelector('[data-testid="panel-notices"]')).toBeTruthy()
    })
    expect(
      el.querySelector('[data-testid="panel-notices"]')!.textContent,
    ).toContain(
      'Register to join the news bulletin, engagement rewards, and the onboarding fund.',
    )
    expect(el.textContent).not.toContain('\u2014')
  })

  it('stands the low-balance notice with its warning tone and clears it when the balance recovers', async () => {
    walletSend.mockImplementation(async (type: string) => {
      if (type === 'popup:loadWalletState') {
        return {
          ...testStore.walletState,
          balance: { total: '50000000', spendable: '50000000' },
        }
      }
      if (type === 'popup:needsUtxoConsolidation') {
        return false
      }
      return undefined
    })
    const el = await mountPage(Panel, {})
    await vi.waitFor(() => {
      expect(el.querySelector('[data-testid="panel-notices"]')).toBeTruthy()
    })
    const band = el.querySelector('[data-testid="panel-notices"]')!
    expect(band.textContent).toContain('Receive Lotus to vote again.')
    const notice = band.querySelector('aside')!
    expect(notice.getAttribute('aria-label')).toBe('Funds notice')
    expect(notice.className).toContain('l-inline-notice--warning')
    // The balance lands in storage from the background; the notice clears in place
    storeWatchers.balance?.({
      total: '12480000000',
      spendable: '12480000000',
    })
    await vi.waitFor(() => {
      expect(el.querySelector('[data-testid="panel-notices"]')).toBeNull()
    })
    expect(el.textContent).not.toContain('\u2014')
  })

  it('follows the vote amount when storage moves it, standing and clearing the band', async () => {
    // Spendable 1.5 XPI covers the 1 XPI default vote amount: no band
    walletSend.mockImplementation(async (type: string) => {
      if (type === 'popup:loadWalletState') {
        return {
          ...testStore.walletState,
          balance: { total: '150000000', spendable: '150000000' },
        }
      }
      if (type === 'popup:needsUtxoConsolidation') {
        return false
      }
      return undefined
    })
    const el = await mountPage(Panel, {})
    await vi.waitFor(() => {
      expect(el.querySelector('[data-state="empty"]')).toBeTruthy()
    })
    expect(el.querySelector('[data-testid="panel-notices"]')).toBeNull()
    // Curation saves a 2 XPI vote amount; the shell re-reads and the band stands
    vi.mocked(
      (await import('@/entrypoints/background/stores/settings')).settingsStore
        .getVoteAmountSatoshis,
    ).mockResolvedValueOnce('200000000')
    storeWatchers.voteAmount?.(undefined)
    await vi.waitFor(() => {
      expect(el.querySelector('[data-testid="panel-notices"]')).toBeTruthy()
    })
    expect(
      el.querySelector('[data-testid="panel-notices"]')!.textContent,
    ).toContain('Receive Lotus to vote again.')
    expect(el.textContent).not.toContain('\u2014')
  })
})

describe('WalletPage renders', () => {
  it('shows the hero, the consolidation card, and the known-transactions empty state', async () => {
    stubFetch([])
    const el = await mountPage(WalletPage, {
      'panel-wallet-state': shallowRef({ ...testStore.walletState }),
      'panel-refresh-wallet': async () => {},
    })
    await vi.waitFor(() => {
      expect(el.textContent).toContain('12,480')
    })
    expect(el.textContent).toContain('Sending is final. There is no undo.')
    expect(el.textContent).toContain('No transactions yet.')
    expect(el.textContent).toContain('Your output set is already consolidated.')
    expect(el.querySelector('[data-state="empty"]')).toBeTruthy()
    // DEV-651: the serif 26px/500 title and the mono text-3xl/500 hero figure
    const title = el.querySelector('h1')!
    expect(title.className).toContain('font-serif')
    expect(title.className).toContain('text-[26px]')
    const figure = el.querySelector('[data-testid="wallet-balance-figure"]')!
    expect(figure.className).toContain('font-mono')
    expect(figure.className).toContain('text-3xl')
    expect(figure.className).toContain('font-medium')
    expect(el.textContent).not.toContain('\u2014')
  })

  it('reduces a rejected Give broadcast to the friendly line and keeps the raw reason under Details', async () => {
    stubFetch([])
    walletSend.mockImplementation(async (type: string) => {
      if (type === 'popup:needsUtxoConsolidation') {
        return false
      }
      if (type === 'popup:sendLotus') {
        return 'Failed getting /broadcast-tx (): 400: Broadcast failed: Transaction rejected by mempool: txn-mempool-conflict'
      }
      return undefined
    })
    const el = await mountPage(WalletPage, {
      'panel-wallet-state': shallowRef({ ...testStore.walletState }),
      'panel-refresh-wallet': async () => {},
    })
    await vi.waitFor(() => {
      expect(el.textContent).toContain('Sending is final. There is no undo.')
    })
    // any address is valid (the mocked validator) and 1 XPI is within spendable;
    // the selectors scope to the Give form, since the Receive form above
    // carries an input with the same data-numeric marker
    const addressInput = el.querySelector(
      'form input[spellcheck="false"]',
    ) as HTMLInputElement
    const valueInput = el.querySelector(
      'form input[data-numeric]',
    ) as HTMLInputElement
    addressInput.value = 'lotus1qrecipient'
    addressInput.dispatchEvent(new Event('input'))
    valueInput.value = '1'
    valueInput.dispatchEvent(new Event('input'))
    await nextTick()
    // the form's submit button, not the page's Give tab; its label carries
    // the amount once the amount field validates
    const giveButton = el.querySelector(
      'form button[type="submit"]',
    ) as HTMLButtonElement
    expect(giveButton).toBeTruthy()
    await vi.waitFor(() => {
      expect(giveButton.textContent!.trim()).toBe('Give 1 XPI')
    })
    giveButton.click()
    await vi.waitFor(() => {
      expect(el.textContent).toContain(
        'Another unconfirmed transaction is already spending the same coins. Nothing was spent.',
      )
    })
    // the raw reason stays available, under Details, never as the headline
    const alert = el.querySelector('[role="alert"]') as HTMLElement
    expect(alert.querySelector('details')).toBeTruthy()
    expect(alert.querySelector('details')!.textContent).toContain(
      'txn-mempool-conflict',
    )
    expect(el.textContent).not.toContain('\u2014')
  })

  it('surfaces a failed defrag as the friendly line with the raw reason under Details (DEV-658)', async () => {
    stubFetch([])
    walletSend.mockImplementation(async (type: string) => {
      if (type === 'popup:needsUtxoConsolidation') {
        return true
      }
      if (type === 'popup:defragWallet') {
        return {
          defragFailed: true,
          reason:
            'Failed getting /broadcast-tx (): 400: Broadcast failed: Transaction rejected by mempool: bad-txns-in-belowout, value in (1.00) < value out (2.00)',
        }
      }
      return undefined
    })
    const el = await mountPage(WalletPage, {
      'panel-wallet-state': shallowRef({ ...testStore.walletState }),
      'panel-refresh-wallet': async () => {},
    })
    await vi.waitFor(() => {
      expect(el.textContent).toContain('outputs. Combining them once')
    })
    const card = el.querySelector(
      '[data-testid="consolidation-card"]',
    ) as HTMLElement
    const consolidateButton = card.querySelector(
      'button',
    ) as HTMLButtonElement
    expect(consolidateButton.textContent!.trim()).toBe('Consolidate')
    consolidateButton.click()
    // the friendly DEV-646 line, not the empty success line, not the raw words
    await vi.waitFor(() => {
      expect(card.textContent).toContain(
        'The coins backing the transaction do not cover the amount plus the fee. Nothing was spent.',
      )
    })
    expect(card.textContent).not.toContain(
      'No low-value outputs needed consolidating.',
    )
    // the raw reason stays available, under Details, never as the headline
    const alert = card.querySelector('[role="alert"]') as HTMLElement
    expect(alert).toBeTruthy()
    expect(alert.querySelector('details')).toBeTruthy()
    expect(alert.querySelector('details')!.textContent).toContain(
      'bad-txns-in-belowout',
    )
    expect(card.textContent).not.toContain('\u2014')
  })

  it('keeps the copy-address control beside the truncated address and clear of the QR', async () => {
    stubFetch([])
    const el = await mountPage(WalletPage, {
      'panel-wallet-state': shallowRef({
        ...testStore.walletState,
        address: MAINNET_ADDRESS,
      }),
      'panel-refresh-wallet': async () => {},
    })
    await vi.waitFor(() => {
      expect(el.querySelector('[data-testid="wallet-qr-stub"]')).toBeTruthy()
    })
    const short = shortAddress(MAINNET_ADDRESS)
    const addressText = Array.from(el.querySelectorAll('span')).find(
      span => span.textContent === short,
    ) as HTMLElement | undefined
    expect(addressText).toBeTruthy()
    // The address text is the shrinkable flex item: min-w-0 lets the row
    // give up width, truncate clips to the middle-ellipsized display form
    expect(addressText!.className).toContain('min-w-0')
    expect(addressText!.className).toContain('truncate')
    expect(addressText!.className).toContain('font-mono')
    expect(addressText!.className).toContain('text-xs')
    expect(addressText!.className).toContain('text-content-muted')
    expect(addressText!.textContent).toBe('lotus_16PS\u20266UG1')
    const addressRow = addressText!.parentElement as HTMLElement
    expect(addressRow.className).toContain('flex')
    const copy = addressRow.querySelector(
      'button[aria-label="Copy wallet address"]',
    )
    expect(copy).toBeTruthy()
    // The copy control stays beside the address span, outside the QR column
    expect(addressText!.nextElementSibling).toBe(copy)
    expect(addressRow.querySelector('[data-testid="wallet-qr-stub"]')).toBeNull()
    const qr = el.querySelector('[data-testid="wallet-qr-stub"]')!
    // The QR stays the sibling column of the hero row, separate from the address row
    expect(qr.parentElement?.className).toContain('flex')
    expect(qr.parentElement?.className).toContain('justify-between')
    expect(qr.parentElement?.className).toContain('gap-4')
    expect(qr.closest('div.mt-1.flex')).toBeNull()
    expect(el.textContent).not.toContain('\u2014')
  })

  it('keeps the empty success line for the genuine no-outputs defrag (DEV-658)', async () => {
    stubFetch([])
    walletSend.mockImplementation(async (type: string) => {
      if (type === 'popup:needsUtxoConsolidation') {
        return true
      }
      if (type === 'popup:defragWallet') {
        return []
      }
      return undefined
    })
    const el = await mountPage(WalletPage, {
      'panel-wallet-state': shallowRef({ ...testStore.walletState }),
      'panel-refresh-wallet': async () => {},
    })
    await vi.waitFor(() => {
      expect(el.textContent).toContain('outputs. Combining them once')
    })
    const card = el.querySelector(
      '[data-testid="consolidation-card"]',
    ) as HTMLElement
    const consolidateButton = card.querySelector(
      'button',
    ) as HTMLButtonElement
    consolidateButton.click()
    await vi.waitFor(() => {
      expect(card.textContent).toContain(
        'No low-value outputs needed consolidating.',
      )
    })
    // the success case carries no failure block and no Details disclosure
    expect(card.querySelector('[role="alert"]')).toBeNull()
    expect(card.querySelector('details')).toBeNull()
    expect(card.textContent).not.toContain('\u2014')
  })
})

describe('CurationPage renders', () => {
  it('renders the rewritten curation helpers and no dash punctuation', async () => {
    stubFetch([])
    testStore.settingsValues['autoHideProfiles'] = 'true'
    testStore.settingsValues['autoHideThreshold'] = '-5000'
    testStore.settingsValues['autoHidePositiveVoteToggle'] = 'true'
    const el = await mountPage(CurationPage, {})
    await vi.waitFor(() => {
      expect(el.textContent).toContain('Rank threshold')
    })
    const text = el.textContent!.replace(/\s+/g, ' ')
    expect(text).toContain(
      'Hides creators ranked below this figure. Ranks can be negative, so a negative figure hides only creators with a negative rank: enter -5000 to hide creators ranked below -5000 XPI.',
    )
    expect(text).toContain(
      'With the switch on, a creator above the rank threshold stays visible only if their positive ratio is at least the figure below, for example 50%. With the switch off, every creator above the rank threshold stays visible.',
    )
    expect(text).toContain(
      'Hides the post in place. The post stays in the thread, its contents are blanked, and a quiet card reading "Hidden by your settings" with a "Show post" control stands in its place. No vote controls appear on the hidden post.',
    )
    expect(text).not.toContain('Nothing is shown in its place')
    expect(text).not.toContain('the sign matters')
    expect(text).not.toContain('one stays visible')
    expect(text).not.toContain('\u2014')
    expect(text).not.toContain('\u2013')
    testStore.settingsValues['autoHideProfiles'] = 'false'
    testStore.settingsValues['autoHideThreshold'] = '-5000'
    testStore.settingsValues['autoHidePositiveVoteToggle'] = 'true'
  })

  it('shows the sign-flip notice for a valid positive threshold and still saves it', async () => {
    stubFetch([])
    testStore.settingsValues['autoHideProfiles'] = 'true'
    testStore.settingsValues['autoHideThreshold'] = '-5000'
    const el = await mountPage(CurationPage, {})
    await vi.waitFor(() => {
      expect(
        el.querySelector('input[aria-label="Rank threshold"]'),
      ).toBeTruthy()
    })
    const input = el.querySelector(
      'input[aria-label="Rank threshold"]',
    ) as HTMLInputElement
    // The default negative threshold carries no sign-flip notice
    expect(el.querySelector('aside[aria-label="Threshold notice"]')).toBeNull()
    input.value = '5000'
    input.dispatchEvent(new Event('input'))
    await nextTick()
    await vi.waitFor(() => {
      expect(
        el.querySelector('aside[aria-label="Threshold notice"]'),
      ).toBeTruthy()
    })
    const notice = el.querySelector(
      'aside[aria-label="Threshold notice"]',
    ) as HTMLElement
    expect(notice.className).toContain('l-inline-notice--info')
    expect(notice.closest('[data-testid="hide-subfields"]')).toBeTruthy()
    expect(notice.textContent!.replace(/\s+/g, ' ')).toContain(
      'A positive figure hides every creator ranked below it, including creators with a positive rank; the default -5000 XPI hides only creators ranked below -5000 XPI.',
    )
    // Zero is valid but not positive, and an invalid value is not valid
    input.value = '0'
    input.dispatchEvent(new Event('input'))
    await nextTick()
    expect(el.querySelector('aside[aria-label="Threshold notice"]')).toBeNull()
    input.value = 'abc'
    input.dispatchEvent(new Event('input'))
    await nextTick()
    expect(el.querySelector('aside[aria-label="Threshold notice"]')).toBeNull()
    // A valid positive figure is informed and saved as typed, never blocked
    input.value = '5000'
    input.dispatchEvent(new Event('input'))
    await nextTick()
    expect(
      el.querySelector('aside[aria-label="Threshold notice"]'),
    ).toBeTruthy()
    input.dispatchEvent(new Event('blur'))
    await vi.waitFor(() => {
      expect(testStore.settingsValues['autoHideThreshold']).toBe('5000')
      expect(el.textContent).toContain('Saved')
    })
    expect(el.textContent).not.toContain('\u2014')
    expect(el.textContent).not.toContain('\u2013')
    testStore.settingsValues['autoHideProfiles'] = 'false'
    testStore.settingsValues['autoHideThreshold'] = '-5000'
  })

  it('keeps the hide sub-fields behind the hide toggle', async () => {
    stubFetch([])
    testStore.settingsValues['autoHideProfiles'] = 'false'
    const el = await mountPage(CurationPage, {})
    await vi.waitFor(() => {
      expect(el.textContent).toContain('Hide low-value creators')
    })
    expect(el.querySelector('[data-testid="hide-subfields"]')).toBeNull()
    const hideSwitch = el.querySelector(
      'button[aria-label="Hide low-value creators"]',
    ) as HTMLButtonElement
    hideSwitch.click()
    await nextTick()
    await vi.waitFor(() => {
      expect(el.querySelector('[data-testid="hide-subfields"]')).toBeTruthy()
    })
    expect(el.textContent).toContain('Rank threshold')
    expect(el.textContent).toContain('XPI')
    // The on switch reads the ink inversion: content track, surface knob
    expect(hideSwitch.className).toContain('bg-content')
    expect(hideSwitch.querySelector('span')!.className).toContain('bg-surface')
    expect(hideSwitch.querySelector('span')!.className).toContain('left-[17px]')
    expect(el.textContent).not.toContain('\u2014')
    testStore.settingsValues['autoHideProfiles'] = 'false'
  })

  it('saves a preset and flashes the Saved indicator', async () => {
    stubFetch([])
    const el = await mountPage(CurationPage, {})
    await vi.waitFor(() => {
      expect(el.textContent).toContain('Vote amount')
    })
    // DEV-651: the serif 26px/500 title and the ruled section framing
    const title = el.querySelector('h1')!
    expect(title.className).toContain('font-serif')
    expect(title.className).toContain('text-[26px]')
    const group = el.querySelector('section')!
    expect(group.className).toContain('border-t')
    expect(group.className).toContain('border-border-strong')
    const head = group.querySelector('h2')!
    expect(head.className).toContain('font-mono')
    expect(head.className).toContain('uppercase')
    const preset = Array.from(el.querySelectorAll('button')).find(button =>
      button.textContent!.trim().startsWith('10'),
    ) as HTMLButtonElement
    preset.click()
    await vi.waitFor(() => {
      expect(testStore.settingsValues['voteAmount']).toBe('10')
      expect(el.textContent).toContain('Saved')
    })
    // The pressed preset reads the ink inversion, not the primary fill
    expect(preset.className).toContain('bg-content')
    expect(preset.className).toContain('text-surface')
    testStore.settingsValues['voteAmount'] = '100'
  })

  it('keeps the ratio sub-field behind the positive-vote toggle', async () => {
    stubFetch([])
    testStore.settingsValues['autoHidePositiveVoteToggle'] = 'false'
    const el = await mountPage(CurationPage, {})
    await vi.waitFor(() => {
      expect(el.textContent).toContain('Keep well-voted creators visible')
    })
    expect(
      el.querySelector('[data-testid="positive-vote-subfields"]'),
    ).toBeNull()
    const voteSwitch = el.querySelector(
      'button[aria-label="Keep well-voted creators visible"]',
    ) as HTMLButtonElement
    expect(voteSwitch.getAttribute('aria-checked')).toBe('false')
    voteSwitch.click()
    await nextTick()
    await vi.waitFor(() => {
      expect(
        el.querySelector('[data-testid="positive-vote-subfields"]'),
      ).toBeTruthy()
      expect(testStore.settingsValues['autoHidePositiveVoteToggle']).toBe(
        'true',
      )
      expect(el.textContent).toContain('Saved')
    })
    expect(el.textContent).toContain('Positive vote ratio')
    expect(el.textContent).not.toContain('\u2014')
    testStore.settingsValues['autoHidePositiveVoteToggle'] = 'true'
  })

  it('hides the ratio sub-field when the positive-vote toggle saves off', async () => {
    stubFetch([])
    const el = await mountPage(CurationPage, {})
    await vi.waitFor(() => {
      expect(el.textContent).toContain('Keep well-voted creators visible')
    })
    expect(
      el.querySelector('[data-testid="positive-vote-subfields"]'),
    ).toBeTruthy()
    const voteSwitch = el.querySelector(
      'button[aria-label="Keep well-voted creators visible"]',
    ) as HTMLButtonElement
    expect(voteSwitch.getAttribute('aria-checked')).toBe('true')
    voteSwitch.click()
    await vi.waitFor(() => {
      expect(
        el.querySelector('[data-testid="positive-vote-subfields"]'),
      ).toBeNull()
      expect(testStore.settingsValues['autoHidePositiveVoteToggle']).toBe(
        'false',
      )
    })
    testStore.settingsValues['autoHidePositiveVoteToggle'] = 'true'
  })
})

describe('SettingsPage renders', () => {
  it('disables the restore action until the phrase validates', async () => {
    stubFetch([])
    const el = await mountPage(SettingsPage, {
      'panel-refresh-wallet': async () => {},
    })
    await vi.waitFor(() => {
      expect(el.textContent).toContain('Restore wallet')
    })
    const button = el.querySelector(
      '[data-testid="restore-button"]',
    ) as HTMLButtonElement
    const textarea = el.querySelector(
      'textarea[placeholder="12 words, separated by spaces"]',
    ) as HTMLTextAreaElement
    expect(button.disabled).toBe(true)
    textarea.value = 'not a phrase'
    textarea.dispatchEvent(new Event('input'))
    await nextTick()
    expect(button.disabled).toBe(true)
    textarea.value = VALID_PHRASE
    textarea.dispatchEvent(new Event('input'))
    await nextTick()
    expect(button.disabled).toBe(false)
    expect(el.textContent).not.toContain('\u2014')
  })

  it('carries the warning notice, the registration badge, and the extension version', async () => {
    stubFetch([])
    const el = await mountPage(SettingsPage, {
      'panel-refresh-wallet': async () => {},
    })
    await vi.waitFor(() => {
      expect(el.textContent).toContain('2.0.0')
    })
    expect(el.textContent).toContain(
      'Anyone with these words can spend your Lotus.',
    )
    expect(el.textContent).toContain('Registered')
    expect(el.textContent).not.toContain('0.12.2')
  })

  it('renders ruled sections with mono uppercase heads and Opt out as a link that opts out', async () => {
    stubFetch([])
    const el = await mountPage(SettingsPage, {
      'panel-refresh-wallet': async () => {},
    })
    await vi.waitFor(() => {
      expect(el.textContent).toContain('Registered')
    })
    // the serif 26px/500 title and six ruled sections with the mono
    // uppercase group heads
    const title = el.querySelector('h1')!
    expect(title.className).toContain('font-serif')
    expect(title.className).toContain('text-[26px]')
    const groups = el.querySelectorAll('section.border-t')
    expect(groups).toHaveLength(6)
    for (const group of groups) {
      expect(group.className).toContain('border-border-strong')
      const head = group.querySelector('h2')!
      expect(head.className).toContain('font-mono')
      expect(head.className).toContain('uppercase')
    }
    // Opt out is the accent link the mockup draws, not a button; clicking
    // it clears the registration in place
    const optOut = el.querySelector(
      '[data-testid="opt-out-link"]',
    ) as HTMLAnchorElement
    expect(optOut.tagName).toBe('A')
    expect(optOut.textContent!.trim()).toBe('Opt out')
    optOut.click()
    await vi.waitFor(() => {
      expect(el.textContent).toContain('Not registered')
      expect(instanceSend).toHaveBeenCalledWith(
        'popup:registerInstance',
        expect.objectContaining({ optin: false }),
      )
    })
    expect(el.textContent).not.toContain('\u2014')
  })

  it('offers Consolidate wallet without the needs-consolidation flag and drives popup:defragWallet', async () => {
    stubFetch([])
    walletSend.mockImplementation(async (type: string) => {
      if (type === 'popup:needsUtxoConsolidation') {
        return false
      }
      if (type === 'popup:defragWallet') {
        return ['txid-1']
      }
      return undefined
    })
    const el = await mountPage(SettingsPage, {
      'panel-refresh-wallet': async () => {},
    })
    await vi.waitFor(() => {
      expect(
        el.querySelector('[data-testid="consolidate-wallet-button"]'),
      ).toBeTruthy()
    })
    // never gated on the consolidation-need getter
    expect(walletSend).not.toHaveBeenCalledWith(
      'popup:needsUtxoConsolidation',
      undefined,
    )
    const button = el.querySelector(
      '[data-testid="consolidate-wallet-button"]',
    ) as HTMLButtonElement
    expect(button.textContent!.trim()).toBe('Consolidate wallet')
    button.click()
    await vi.waitFor(() => {
      expect(walletSend).toHaveBeenCalledWith(
        'popup:defragWallet',
        undefined,
      )
    })
    expect(el.textContent).not.toContain('\u2014')
  })

  it('refuses Consolidate wallet once the marker turns pending and never defrags', async () => {
    stubFetch([])
    const el = await mountPage(SettingsPage, {
      'panel-refresh-wallet': async () => {},
    })
    await vi.waitFor(() => {
      expect(
        el.querySelector('[data-testid="consolidate-wallet-button"]'),
      ).toBeTruthy()
    })
    const button = el.querySelector(
      '[data-testid="consolidate-wallet-button"]',
    ) as HTMLButtonElement
    migrationNeedsMigration.mockResolvedValue(true)
    button.click()
    await vi.waitFor(() => {
      expect(
        el.querySelector('[data-testid="panel-migration-gate"]'),
      ).toBeTruthy()
    })
    expect(walletSend).not.toHaveBeenCalledWith(
      'popup:defragWallet',
      undefined,
    )
  })
})

describe('Panel gates the workspace behind the migration marker', () => {
  it('blocks the shell and every wallet read while the migration is pending', async () => {
    migrationNeedsMigration.mockResolvedValue(true)
    stubFetch([])
    const el = await mountPage(Panel, {})
    await vi.waitFor(() => {
      expect(
        el.querySelector('[data-testid="panel-migration-gate"]'),
      ).toBeTruthy()
    })
    expect(el.textContent).toContain(PANEL_MIGRATION_GATE_COPY.claim)
    expect(el.querySelector('[data-testid="panel-topbar"]')).toBeTruthy()
    expect(el.querySelector('[data-testid="panel-nav"]')).toBeNull()
    expect(el.querySelector('[data-testid="panel-notices"]')).toBeNull()
    expect(el.textContent).not.toContain('Your wallet and your votes')
    expect(walletSend).not.toHaveBeenCalled()
    expect(panelSend).not.toHaveBeenCalled()
    expect(el.textContent).not.toContain('\u2014')
  })

  it('keeps the gate armed when the marker read fails', async () => {
    migrationNeedsMigration.mockRejectedValueOnce(new Error('storage down'))
    stubFetch([])
    const el = await mountPage(Panel, {})
    await vi.waitFor(() => {
      expect(
        el.querySelector('[data-testid="panel-migration-gate"]'),
      ).toBeTruthy()
    })
    expect(walletSend).not.toHaveBeenCalled()
    expect(panelSend).not.toHaveBeenCalled()
  })

  it('unlocks the shell in place when the marker lands', async () => {
    migrationNeedsMigration.mockResolvedValue(true)
    stubFetch([])
    const el = await mountPage(Panel, {})
    await vi.waitFor(() => {
      expect(
        el.querySelector('[data-testid="panel-migration-gate"]'),
      ).toBeTruthy()
    })
    migrationNeedsMigration.mockResolvedValue(false)
    migrationWatcher.completed?.(true)
    await vi.waitFor(() => {
      expect(el.querySelector('[data-testid="panel-nav"]')).toBeTruthy()
    })
    expect(el.querySelector('[data-testid="panel-migration-gate"]')).toBeNull()
    await vi.waitFor(() => {
      expect(panelSend).toHaveBeenCalledWith(
        'panel:getVoteLedger',
        undefined,
      )
      expect(walletSend).toHaveBeenCalledWith(
        'popup:loadWalletState',
        undefined,
      )
    })
    expect(el.textContent).not.toContain('\u2014')
  })
})

describe('wallet-touching panel pages refuse while the migration is pending', () => {
  it('holds the Overview page behind the gate without loading wallet or rank data', async () => {
    migrationNeedsMigration.mockResolvedValue(true)
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const el = await mountPage(OverviewPage, shellProvides([entry()]))
    await vi.waitFor(() => {
      expect(
        el.querySelector('[data-testid="panel-migration-gate"]'),
      ).toBeTruthy()
    })
    expect(el.textContent).toContain(PANEL_MIGRATION_GATE_COPY.claim)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(walletSend).not.toHaveBeenCalled()
    expect(el.textContent).not.toContain('Your wallet and your votes')
    expect(el.textContent).not.toContain('\u2014')
  })

  it('refuses the Overview Retry action once the marker turns pending', async () => {
    stubFetch([fetchNetworkError])
    const el = await mountPage(OverviewPage, shellProvides([entry()]))
    await vi.waitFor(() => {
      expect(el.querySelector('[data-state="offline"]')).toBeTruthy()
    })
    const retry = Array.from(el.querySelectorAll('button')).find(
      button => button.textContent!.trim() === 'Retry',
    ) as HTMLButtonElement
    const callsBefore = walletSend.mock.calls.length
    migrationNeedsMigration.mockResolvedValue(true)
    retry.click()
    await vi.waitFor(() => {
      expect(
        el.querySelector('[data-testid="panel-migration-gate"]'),
      ).toBeTruthy()
    })
    expect(walletSend.mock.calls.length).toBe(callsBefore)
  })

  it('holds the Wallet page behind the gate without reading consolidation state', async () => {
    migrationNeedsMigration.mockResolvedValue(true)
    stubFetch([])
    const el = await mountPage(WalletPage, {
      'panel-wallet-state': shallowRef({ ...testStore.walletState }),
      'panel-refresh-wallet': async () => {},
    })
    await vi.waitFor(() => {
      expect(
        el.querySelector('[data-testid="panel-migration-gate"]'),
      ).toBeTruthy()
    })
    expect(el.textContent).toContain(PANEL_MIGRATION_GATE_COPY.claim)
    expect(el.textContent).not.toContain('12,480')
    expect(walletSend).not.toHaveBeenCalled()
    expect(el.textContent).not.toContain('\u2014')
  })

  it('refuses a Give once the marker turns pending and never sends', async () => {
    stubFetch([])
    const el = await mountPage(WalletPage, {
      'panel-wallet-state': shallowRef({ ...testStore.walletState }),
      'panel-refresh-wallet': async () => {},
    })
    await vi.waitFor(() => {
      expect(el.textContent).toContain('Sending is final. There is no undo.')
    })
    const addressInput = el.querySelector(
      'form input[spellcheck="false"]',
    ) as HTMLInputElement
    const valueInput = el.querySelector(
      'form input[data-numeric]',
    ) as HTMLInputElement
    addressInput.value = 'lotus1qrecipient'
    addressInput.dispatchEvent(new Event('input'))
    valueInput.value = '1'
    valueInput.dispatchEvent(new Event('input'))
    await nextTick()
    const giveButton = el.querySelector(
      'form button[type="submit"]',
    ) as HTMLButtonElement
    await vi.waitFor(() => {
      expect(giveButton.textContent!.trim()).toBe('Give 1 XPI')
    })
    migrationNeedsMigration.mockResolvedValue(true)
    giveButton.click()
    await vi.waitFor(() => {
      expect(
        el.querySelector('[data-testid="panel-migration-gate"]'),
      ).toBeTruthy()
    })
    expect(walletSend).not.toHaveBeenCalledWith(
      'popup:sendLotus',
      expect.anything(),
    )
  })

  it('refuses a consolidation once the marker turns pending and never defrags', async () => {
    stubFetch([])
    walletSend.mockImplementation(async (type: string) => {
      if (type === 'popup:needsUtxoConsolidation') {
        return true
      }
      return undefined
    })
    const el = await mountPage(WalletPage, {
      'panel-wallet-state': shallowRef({ ...testStore.walletState }),
      'panel-refresh-wallet': async () => {},
    })
    await vi.waitFor(() => {
      expect(el.textContent).toContain('outputs. Combining them once')
    })
    const card = el.querySelector(
      '[data-testid="consolidation-card"]',
    ) as HTMLElement
    const consolidateButton = card.querySelector('button') as HTMLButtonElement
    migrationNeedsMigration.mockResolvedValue(true)
    consolidateButton.click()
    await vi.waitFor(() => {
      expect(
        el.querySelector('[data-testid="panel-migration-gate"]'),
      ).toBeTruthy()
    })
    expect(walletSend).not.toHaveBeenCalledWith(
      'popup:defragWallet',
      undefined,
    )
  })

  it('holds the Settings page behind the gate without reading wallet state', async () => {
    migrationNeedsMigration.mockResolvedValue(true)
    stubFetch([])
    const el = await mountPage(SettingsPage, {
      'panel-refresh-wallet': async () => {},
    })
    await vi.waitFor(() => {
      expect(
        el.querySelector('[data-testid="panel-migration-gate"]'),
      ).toBeTruthy()
    })
    expect(el.textContent).toContain(PANEL_MIGRATION_GATE_COPY.claim)
    expect(el.textContent).not.toContain('Restore wallet')
    expect(walletSend).not.toHaveBeenCalled()
    expect(el.textContent).not.toContain('\u2014')
  })

  it('refuses to reveal the recovery phrase once the marker turns pending', async () => {
    stubFetch([])
    const el = await mountPage(SettingsPage, {
      'panel-refresh-wallet': async () => {},
    })
    await vi.waitFor(() => {
      expect(el.textContent).toContain('Recovery phrase')
    })
    const reveal = Array.from(el.querySelectorAll('button')).find(
      button => button.textContent!.trim() === 'Reveal',
    ) as HTMLButtonElement
    migrationNeedsMigration.mockResolvedValue(true)
    reveal.click()
    await vi.waitFor(() => {
      expect(
        el.querySelector('[data-testid="panel-migration-gate"]'),
      ).toBeTruthy()
    })
    expect(walletSend).not.toHaveBeenCalledWith(
      'popup:loadSeedPhrase',
      undefined,
    )
  })

  it('refuses to restore a phrase once the marker turns pending', async () => {
    stubFetch([])
    const el = await mountPage(SettingsPage, {
      'panel-refresh-wallet': async () => {},
    })
    await vi.waitFor(() => {
      expect(el.textContent).toContain('Restore wallet')
    })
    const textarea = el.querySelector(
      'textarea[placeholder="12 words, separated by spaces"]',
    ) as HTMLTextAreaElement
    textarea.value = VALID_PHRASE
    textarea.dispatchEvent(new Event('input'))
    await nextTick()
    const restoreButton = el.querySelector(
      '[data-testid="restore-button"]',
    ) as HTMLButtonElement
    expect(restoreButton.disabled).toBe(false)
    migrationNeedsMigration.mockResolvedValue(true)
    restoreButton.click()
    await vi.waitFor(() => {
      expect(
        el.querySelector('[data-testid="panel-migration-gate"]'),
      ).toBeTruthy()
    })
    expect(walletSend).not.toHaveBeenCalledWith(
      'popup:initializeWallet',
      expect.anything(),
    )
  })

  it('refuses registration once the marker turns pending and never loads the signing key', async () => {
    vi.mocked(
      (await import('@/entrypoints/background/stores/instance')).instanceStore
        .getRegisterStatus,
    ).mockResolvedValueOnce(false)
    stubFetch([])
    const el = await mountPage(SettingsPage, {
      'panel-refresh-wallet': async () => {},
    })
    await vi.waitFor(() => {
      expect(
        Array.from(el.querySelectorAll('button')).some(
          button => button.textContent!.trim() === 'Register',
        ),
      ).toBe(true)
    })
    const register = Array.from(el.querySelectorAll('button')).find(
      button => button.textContent!.trim() === 'Register',
    ) as HTMLButtonElement
    migrationNeedsMigration.mockResolvedValue(true)
    register.click()
    await vi.waitFor(() => {
      expect(
        el.querySelector('[data-testid="panel-migration-gate"]'),
      ).toBeTruthy()
    })
    expect(walletSend).not.toHaveBeenCalledWith(
      'popup:loadSigningKey',
      undefined,
    )
    expect(instanceSend).not.toHaveBeenCalledWith(
      'popup:registerInstance',
      expect.anything(),
    )
  })
})

describe('panel-format aggregate referent', () => {
  it('labels the ledger aggregate line with the strip vocabulary and keeps the row format', () => {
    expect(aggregateLine(24, 3)).toBe(
      'Revealed sentiment on this post: 89% positive \u00b7 24 Endorse, 3 Flag',
    )
    expect(aggregateLine(3, 0)).toBe(
      'Revealed sentiment on this post: 100% positive \u00b7 3 Endorse, 0 Flag',
    )
    expect(aggregateLine(0, 0)).toBe(
      'No revealed sentiment on this post yet.',
    )
    for (const line of [
      aggregateLine(24, 3),
      aggregateLine(3, 0),
      aggregateLine(0, 0),
    ]) {
      expect(line).not.toContain('\u2014')
      expect(line).not.toContain('\u2013')
    }
  })
})

describe('panel-format row date', () => {
  it('formats a row timestamp with the vote time of day in US locale', () => {
    const iso = new Date(2026, 11, 12, 14, 41).toISOString()
    expect(formatDateShortWithTime(iso)).toBe('Dec 12, 2:41 PM')
    expect(formatDateShortWithTime('not a date')).toBe('')
    // The short date formatter keeps its date-only contract
    expect(formatDateShort(iso)).toBe('Dec 12')
    for (const formatted of [
      formatDateShort(iso),
      formatDateShortWithTime(iso),
    ]) {
      expect(formatted).not.toContain('\u2014')
      expect(formatted).not.toContain('\u2013')
    }
  })
})

describe('Panel hash routing', () => {
  it('parses the page and focus request purely', () => {
    expect(parsePanelHash('#curation?focus=vote-amount')).toEqual({
      page: 'curation',
      focus: 'vote-amount',
    })
    expect(parsePanelHash('curation?focus=vote-amount')).toEqual({
      page: 'curation',
      focus: 'vote-amount',
    })
    expect(parsePanelHash('#curation')).toEqual({
      page: 'curation',
      focus: null,
    })
    expect(parsePanelHash('')).toEqual({ page: 'overview', focus: null })
    expect(parsePanelHash('#settings')).toEqual({
      page: 'settings',
      focus: null,
    })
    // The focus suffix is meaningful only on Curation and only for its vote amount
    expect(parsePanelHash('#wallet?focus=vote-amount')).toEqual({
      page: 'wallet',
      focus: null,
    })
    expect(parsePanelHash('#curation?focus=other')).toEqual({
      page: 'curation',
      focus: null,
    })
    expect(parsePanelHash('#unknown?focus=vote-amount')).toEqual({
      page: 'overview',
      focus: null,
    })
  })

  it('opens Curation with the custom amount input focused from the deep-link hash', async () => {
    stubFetch([])
    window.location.hash = '#curation?focus=vote-amount'
    const el = await mountPage(Panel, {})
    await vi.waitFor(() => {
      expect(el.querySelector('h1')?.textContent?.trim()).toBe('Curation')
      const input = el.querySelector(
        'input[inputmode="decimal"]',
      ) as HTMLInputElement | null
      expect(input).toBeTruthy()
      expect(document.activeElement).toBe(input)
    })
    expect(el.querySelector('h1')?.textContent?.trim()).toBe('Curation')
    expect(el.textContent).not.toContain('\u2014')
  })

  it('selects Curation from the plain hash without focusing the input', async () => {
    stubFetch([])
    window.location.hash = '#curation'
    const el = await mountPage(Panel, {})
    await vi.waitFor(() => {
      expect(el.querySelector('h1')?.textContent?.trim()).toBe('Curation')
      expect(
        el.querySelector('input[inputmode="decimal"]'),
      ).toBeTruthy()
    })
    const input = el.querySelector(
      'input[inputmode="decimal"]',
    ) as HTMLInputElement
    expect(document.activeElement).not.toBe(input)
  })
})

describe('Panel topbar truncates the account address inside its flex share', () => {
  it('shortAddress middle-ellipsizes a lotus_ address and leaves short inputs unchanged', () => {
    expect(shortAddress(MAINNET_ADDRESS)).toBe('lotus_16PS\u20266UG1')
    expect(shortAddress('lotus_16PSJQ6U1')).toBe('lotus_16PSJQ6U1')
    // The removed colon form is not a silent full-address passthrough
    expect(shortAddress('lotus:qrx7k3defgh4wp2')).toBe('lotus:qrx7\u20264wp2')
  })

  it('renders the shortened address with min-w-0 and truncate, balance stacked above it, lockup and Mainnet untouched', async () => {
    walletSend.mockImplementation(async (type: string) => {
      if (type === 'popup:loadWalletState') {
        return { ...testStore.walletState, address: MAINNET_ADDRESS }
      }
      if (type === 'popup:needsUtxoConsolidation') {
        return false
      }
      return undefined
    })
    stubFetch([])
    const el = await mountPage(Panel, {})
    await vi.waitFor(() => {
      const adr = el.querySelector(
        '[data-testid="panel-topbar"] [data-numeric]',
      )?.nextElementSibling
      expect(adr?.textContent?.trim()).toBe('lotus_16PS\u20266UG1')
    })
    const topbar = el.querySelector('[data-testid="panel-topbar"]')!
    const bal = topbar.querySelector('[data-numeric]')!
    const acct = bal.parentElement as HTMLElement
    const adr = bal.nextElementSibling as HTMLElement
    // The flex share: the account grid can shrink below its content width
    // and the address line clips to the middle-ellipsized display form
    expect(acct.className).toContain('grid')
    expect(acct.className).toContain('min-w-0')
    expect(acct.className).toContain('text-right')
    expect(adr.className).toContain('truncate')
    expect(adr.className).toContain('font-mono')
    expect(adr.className).toContain('text-content-subtle')
    expect(adr.textContent!.trim()).toBe('lotus_16PS\u20266UG1')
    expect(adr.textContent).not.toContain(MAINNET_ADDRESS)
    // Balance stays stacked above the address in the same grid
    expect(bal.textContent!.replace(/\s+/g, ' ').trim()).toBe('12,480 XPI')
    // The lockup and Mainnet label stay untouched beside the account block
    expect(topbar.querySelector('.font-serif')!.textContent!.trim()).toBe(
      'Lotusia',
    )
    expect(topbar.querySelector('span.uppercase')!.textContent!.trim()).toBe(
      'RANK',
    )
    expect(
      topbar.querySelector('.bg-success')!.parentElement!.textContent!.trim(),
    ).toBe('Mainnet')
    expect(el.textContent).not.toContain('\u2014')
  })
})
