<script lang="ts">
/** The four workspace pages the shell can show */
export type PanelPage = 'overview' | 'wallet' | 'curation' | 'settings'
/** The in-page focus request a hash suffix may carry */
export type PanelFocus = 'vote-amount'
/** The page and optional focus request a panel hash resolves to */
export interface PanelHashRoute {
  page: PanelPage
  focus: PanelFocus | null
}
/** The known pages, in nav order */
const PANEL_HASH_PAGES: readonly PanelPage[] = [
  'overview',
  'wallet',
  'curation',
  'settings',
]

/**
 * Resolve the panel's hash to the page and optional focus request.
 * Unknown pages fall back to Overview; `#curation?focus=vote-amount`
 * selects Curation and asks its custom amount input to take focus.
 * @param hash - The location hash, with or without the leading hash mark
 * @returns {PanelHashRoute} The resolved page and focus request
 */
export function parsePanelHash(hash: string): PanelHashRoute {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash
  const [rawPage = '', query = ''] = raw.split('?')
  const page = PANEL_HASH_PAGES.find(known => known === rawPage) ?? 'overview'
  const focus =
    page === 'curation' &&
    new URLSearchParams(query).get('focus') === 'vote-amount'
      ? 'vote-amount'
      : null
  return { page, focus }
}
</script>
<script setup lang="ts">
/**
 * The side panel shell (DEV-650): the mockup's 58/42 composition, drawn
 * locally because the mockup names the published LAppShell a design-model
 * gap and composes its own grid (extension-index.html, frames 13-21). One
 * 58px topbar carries the wordmark lockup GlanceHeader already renders,
 * the net dot with its mono Mainnet label, and the stacked mono account
 * block; a 42px nav lays the four destinations out at equal widths with
 * the 2px underline on the active page; the page fills the rest. No
 * footer band. The nav stays horizontal at the panel's widths (400 and
 * 600); no sidebar (standing W8 ruling).
 *
 * The shell owns the whole-panel reads, the own-vote ledger, the wallet
 * state, registration, and the vote amount, and provides the ledger and
 * the wallet state to the pages; each page loads only what it alone
 * needs. The whole-panel notices (DEV-648), the unregistered notice and
 * the low-balance notice, stand in the band anchored between the topbar
 * and the nav, on the shell's own reads. The page region restates the
 * dense scope the published shell carried, so the pages' density reads
 * stay what they were.
 *
 * Vue components
 */
import { LInlineNotice, type AppShellNavItem } from '@lotusia/ui'
import {
  computed,
  markRaw,
  onBeforeUnmount,
  onMounted,
  provide,
  shallowRef,
} from 'vue'
import type { Component } from 'vue'
/** Types */
import type { Unwatch } from 'wxt/utils/storage'
import type { VoteLedgerEntry } from '@/entrypoints/background/stores/vote-ledger'
import type { UIWalletState } from '@/entrypoints/background/stores/wallet'
/** Modules */
import {
  panelMessaging,
  walletMessaging,
} from '@/entrypoints/background/messaging'
import { instanceStore } from '@/entrypoints/background/stores/instance'
import { settingsStore } from '@/entrypoints/background/stores/settings'
import { walletStore } from '@/entrypoints/background/stores/wallet'
import { formatXPI, shortAddress } from '@/components/pages/panel/panel-format'
import OverviewPage from '@/components/pages/panel/OverviewPage.vue'
import WalletPage from '@/components/pages/panel/WalletPage.vue'
import CurationPage from '@/components/pages/panel/CurationPage.vue'
import SettingsPage from '@/components/pages/panel/SettingsPage.vue'
import PanelMigrationGate from '@/components/pages/panel/PanelMigrationGate.vue'
import { usePanelMigrationGate } from '@/components/pages/panel/use-migration-gate'
/**
 * Constants
 */
/** The four shell pages, in nav order */
const PANEL_PAGES: Array<{ page: PanelPage; label: string }> = [
  { page: 'overview', label: 'Overview' },
  { page: 'wallet', label: 'Wallet' },
  { page: 'curation', label: 'Curation' },
  { page: 'settings', label: 'Settings' },
]
/** One component per page, marked raw so Vue never treats them as reactive data */
const PAGE_COMPONENTS: Record<PanelPage, Component> = {
  overview: markRaw(OverviewPage),
  wallet: markRaw(WalletPage),
  curation: markRaw(CurationPage),
  settings: markRaw(SettingsPage),
}
/**
 * Vue refs
 */
/** The user's own votes, read through the background's ledger store */
const ledgerEntries = shallowRef<VoteLedgerEntry[]>([])
/** The wallet's user-facing state, read through the background's wallet manager */
const walletState = shallowRef<UIWalletState | null>(null)
/** Which shell page is active */
const activePage = shallowRef<PanelPage>('overview')
/** The active page's requested focus target, from the hash suffix */
const focusRequest = shallowRef<PanelFocus | null>(null)
/** The instance's registration flag, false until a read says otherwise */
const registered = shallowRef(false)
/** True once the registration read has settled, so the notice waits for a real read */
const registrationRead = shallowRef(false)
/** The current vote amount, in satoshis, from the settings store */
const voteAmountSats = shallowRef('0')
/** The balance storage watcher, removed before the panel document unmounts */
let balanceUnwatch: Unwatch | undefined
/** The registration storage watcher, removed before the panel document unmounts */
let registrationUnwatch: Unwatch | undefined
/** The vote amount storage watcher, removed before the panel document unmounts */
let voteAmountUnwatch: Unwatch | undefined
/**
 * The v1 migration gate (DEV-764): the shell renders no nav, notices, or
 * pages and makes no wallet or ledger read until the shared pending
 * condition clears; the marker watcher unlocks the workspace in place.
 */
const { gate } = usePanelMigrationGate({ onReady: startContent })
/**
 * View computed properties
 */
/** The shell nav: one entry per page, active on the current hash */
const nav = computed<AppShellNavItem[]>(() =>
  PANEL_PAGES.map(({ page, label }) => ({
    label,
    href: `#${page}`,
    active: activePage.value === page,
  })),
)
/** The active page's component */
const activeComponent = computed(() => PAGE_COMPONENTS[activePage.value])
/** The unregistered notice stands whenever the instance is unregistered */
const showRegistrationNotice = computed(
  () => registrationRead.value && !registered.value,
)
/** The wallet can afford the next vote; no wallet state yet cannot mean unfunded */
const funded = computed(() => {
  const spendable = walletState.value?.balance.spendable
  if (!spendable) {
    return true
  }
  return BigInt(spendable) >= BigInt(voteAmountSats.value || '0')
})
/** The low-balance notice stands whenever the next vote would fail */
const showFundsNotice = computed(() => !funded.value)
/** The band stands when either whole-panel notice has something to say */
const showNoticeBand = computed(
  () => showRegistrationNotice.value || showFundsNotice.value,
)
/**
 * Vue lifecycle hooks
 */
onMounted(() => {
  applyHash()
  window.addEventListener('hashchange', applyHash)
})
onBeforeUnmount(() => {
  window.removeEventListener('hashchange', applyHash)
  balanceUnwatch?.()
  registrationUnwatch?.()
  voteAmountUnwatch?.()
})
/**
 * Functions
 */
/** The nav anchors carry the page in the hash; no router sits under the shell */
function applyHash(): void {
  const route = parsePanelHash(window.location.hash)
  activePage.value = route.page
  focusRequest.value = route.focus
}
/**
 * Load the shell's whole-panel reads once the migration gate is clear:
 * the own-vote ledger, the wallet state, the notice band's reads, and the
 * store watchers. A pending migration never reaches this path, so no
 * wallet state loads and no page mounts behind the gate.
 */
async function startContent(): Promise<void> {
  try {
    ledgerEntries.value = await panelMessaging.sendMessage(
      'panel:getVoteLedger',
      undefined,
    )
  } catch (e) {
    console.error('failed to read the own-vote ledger', e)
  }
  await refreshWallet()
  // The band's reads settle before their watchers attach, so the notices
  // stand on real reads and follow the stores from then on
  await Promise.allSettled([readRegistration(), readVoteAmount()])
  registrationUnwatch = instanceStore.registeredStorageItem.watch(value => {
    registered.value = value === true
  })
  voteAmountUnwatch = settingsStore.voteAmountStorageItem.watch(() => {
    void readVoteAmount()
  })
  // Balance updates land in storage from the background; reflect them in place
  balanceUnwatch = walletStore.balanceStorageItem.watch(newValue => {
    if (walletState.value && newValue && typeof newValue === 'object') {
      walletState.value = { ...walletState.value, balance: newValue }
    }
  })
}
/**
 * Read the registration flag from the instance store; a failed read leaves
 * the flag false, so the unregistered notice stands as it does on Overview.
 */
async function readRegistration(): Promise<void> {
  try {
    registered.value = (await instanceStore.getRegisterStatus()) === true
  } catch (e) {
    console.error('failed to read the registration flag', e)
  } finally {
    registrationRead.value = true
  }
}
/**
 * Read the vote amount in satoshis; a failed read leaves the previous
 * amount, and zero cannot make the low-balance notice stand.
 */
async function readVoteAmount(): Promise<void> {
  try {
    voteAmountSats.value = await settingsStore.getVoteAmountSatoshis()
  } catch (e) {
    console.error('failed to read the vote amount', e)
  }
}
/**
 * Reload the wallet state from the background; a restore on the Settings
 * page calls this so the shell's account context follows immediately.
 */
async function refreshWallet(): Promise<void> {
  try {
    walletState.value = await walletMessaging.sendMessage(
      'popup:loadWalletState',
      undefined,
    )
  } catch (e) {
    console.error('failed to read the wallet state', e)
  }
}
/**
 * Vue prop drilling
 */
/** The pages read the ledger, the wallet state, and the wallet refresh through these */
provide('vote-ledger-entries', ledgerEntries)
provide('panel-wallet-state', walletState)
provide('panel-refresh-wallet', refreshWallet)
provide('panel-focus', focusRequest)
</script>
<!--
  Vue template
-->
<template>
  <!-- The frame owns the viewport minimum: the chrome rows keep their fixed
       heights and the page region scrolls beneath them, the way the mockup's
       grid scrolls only its main row. -->
  <div class="flex min-h-dvh flex-col bg-surface text-content">
    <!-- The 58px topbar (DEV-650): the wordmark lockup GlanceHeader carries,
         the net dot with its mono Mainnet label, and the stacked mono
         account block, right-aligned -->
    <header
      data-testid="panel-topbar"
      class="flex h-[58px] shrink-0 items-center justify-between gap-2.5 border-b border-border px-3.5"
    >
      <div class="flex min-w-0 items-baseline gap-[7px]">
        <span
          class="font-serif text-lg font-semibold leading-none tracking-tight"
        >
          Lotusia
        </span>
        <span
          class="font-mono text-xs font-medium uppercase leading-none tracking-[0.13em] text-content-subtle"
        >
          RANK
        </span>
      </div>
      <div
        class="flex items-center gap-[5px] font-mono text-xs leading-none text-content-muted whitespace-nowrap"
      >
        <span
          class="size-1.5 rounded-full bg-success"
          aria-hidden="true"
        ></span>
        Mainnet
      </div>
      <div v-if="walletState" class="grid min-w-0 gap-px text-right">
        <span
          data-numeric
          class="font-mono text-xs font-medium leading-[1.2] tabular-nums"
        >
          {{ formatXPI(walletState.balance.total) }} XPI
        </span>
        <span
          class="truncate font-mono text-xs leading-[1.2] text-content-subtle"
        >
          {{ shortAddress(walletState.address) }}
        </span>
      </div>
    </header>
    <!-- The migration gate (DEV-764): the panel renders no nav, notice
         band, or pages, and loads no wallet state, while a v1 migration
         marker is pending -->
    <main
      v-if="gate === 'pending'"
      class="panel-page min-h-0 flex-1 px-3.5 pt-3 pb-3.5"
      data-density="dense"
    >
      <PanelMigrationGate />
    </main>
    <template v-else-if="gate === 'ready'">
      <!-- The notice band (DEV-648): the whole-panel notices, anchored above
           the nav, below the topbar, the placement the mockup's frames draw -->
      <div
        v-if="showNoticeBand"
        class="flex flex-col gap-2 px-5 py-[var(--density-row-py)]"
        data-testid="panel-notices"
      >
        <LInlineNotice
          v-if="showRegistrationNotice"
          label="Registration notice"
          eyebrow="Stewardship"
          tone="info"
          claim="Register to join the news bulletin, engagement rewards, and the onboarding fund."
        >
          <template #cta>
            <a class="l-inline-notice__cta" href="#settings"
              >Register in Settings</a
            >
          </template>
        </LInlineNotice>
        <LInlineNotice
          v-if="showFundsNotice"
          label="Funds notice"
          eyebrow="Low balance"
          tone="warning"
          claim="Your spendable balance is below your vote amount. Receive Lotus to vote again."
        />
      </div>
      <!-- The 42px nav: the four destinations at equal widths, the active page
           underlined with the 2px rule the mockup draws -->
      <nav
        data-testid="panel-nav"
        aria-label="Workspace"
        class="flex h-[42px] shrink-0 items-stretch border-b border-border px-1.5"
      >
        <a
          v-for="item in nav"
          :key="item.href"
          :href="item.href"
          :aria-current="item.active ? 'page' : undefined"
          class="flex flex-1 items-center justify-center border-b-2 pt-0.5 text-xs font-medium"
          :class="
            item.active
              ? 'border-content text-content'
              : 'border-transparent text-content-muted'
          "
        >
          {{ item.label }}
        </a>
      </nav>
      <!-- The page region: the mockup's main row, scrolling under the fixed
           chrome. The dense scope is restated here because the published shell
           carried it and the pages read its density tokens. -->
      <main
        class="panel-page min-h-0 flex-1 px-3.5 pt-3 pb-3.5"
        data-density="dense"
      >
        <component :is="activeComponent" />
      </main>
    </template>
  </div>
</template>
<!--
  Vue style
-->
<style lang="css">
/* The page region is the panel's only scroll container, and the mockup
   draws no scrollbar on it (frames 13-21); the rule hides it on both the
   standard property and the WebKit prefix the panel's engine speaks. */
.panel-page {
  scrollbar-width: none;
}
.panel-page::-webkit-scrollbar {
  display: none;
}
</style>
