<script setup lang="ts">
/**
 * The side panel shell (DEV-631): LAppShell's responsive behavior is the
 * shell, and the nav stays the horizontal strip at the panel's widths (400
 * and 600), below the shell's md breakpoint; no sidebar. Four destinations,
 * Overview first: Overview, Wallet, Curation, Settings. The shell owns the
 * whole-panel reads, the own-vote ledger, the wallet state, registration,
 * and the vote amount, and provides the ledger and the wallet state to the
 * pages; each page loads only what it alone needs. The whole-panel notices
 * (DEV-648), the unregistered notice and the low-balance notice, stand in
 * the band the shell anchors above the nav, on the shell's own reads.
 *
 * Vue components
 */
import {
  LAppShell,
  LContainer,
  LInlineNotice,
  type AppShellNavItem,
} from '@lotusia/ui'
import { computed, markRaw, onBeforeUnmount, onMounted, provide, shallowRef } from 'vue'
import type { Component } from 'vue'
/** Types */
import type { Unwatch } from 'wxt/utils/storage'
import type { VoteLedgerEntry } from '@/entrypoints/background/stores/vote-ledger'
import type { UIWalletState } from '@/entrypoints/background/stores/wallet'
/** Modules */
import { panelMessaging, walletMessaging } from '@/entrypoints/background/messaging'
import { instanceStore } from '@/entrypoints/background/stores/instance'
import { settingsStore } from '@/entrypoints/background/stores/settings'
import { walletStore } from '@/entrypoints/background/stores/wallet'
import { formatXPI, shortAddress } from '@/components/pages/panel/panel-format'
import OverviewPage from '@/components/pages/panel/OverviewPage.vue'
import WalletPage from '@/components/pages/panel/WalletPage.vue'
import CurationPage from '@/components/pages/panel/CurationPage.vue'
import SettingsPage from '@/components/pages/panel/SettingsPage.vue'
import logoUrl from '~/assets/Lotusia-Logo.png'
/**
 * Local types
 */
type PanelPage = 'overview' | 'wallet' | 'curation' | 'settings'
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
onMounted(async () => {
  applyHash()
  window.addEventListener('hashchange', applyHash)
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
  const page = window.location.hash.slice(1) as PanelPage
  activePage.value =
    PANEL_PAGES.find(({ page: known }) => known === page)?.page ?? 'overview'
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
</script>
<!--
  Vue template
-->
<template>
  <!-- The frame holds the viewport minimum so the shell fills exactly the
       space below the band; the shell never scrolls a short page by the
       band's height. -->
  <div class="flex min-h-dvh flex-col bg-surface text-content">
    <!-- The notice band (DEV-648): the whole-panel notices, anchored above
         the nav, the placement the site's announcement bands use -->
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
          <a class="l-inline-notice__cta" href="#settings">Register in Settings</a>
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
    <LAppShell :nav="nav" class="panel-shell flex-1">
      <template #brand>
        <img :src="logoUrl" alt="" class="w-28" />
      </template>
      <template #network>
        <span class="inline-flex items-center gap-1.5 text-xs text-content-muted">
          <span class="size-1.5 rounded-full bg-success" aria-hidden="true"></span>
          Mainnet
        </span>
      </template>
      <template #account>
        <span
          v-if="walletState"
          class="inline-flex items-baseline gap-2 text-xs text-content-muted"
        >
          <span data-numeric class="font-medium text-content">
            {{ formatXPI(walletState.balance.total) }} XPI
          </span>
          <span class="font-mono">{{ shortAddress(walletState.address) }}</span>
        </span>
      </template>
      <LContainer width="app">
        <component :is="activeComponent" />
      </LContainer>
      <template #footer>
        <p>Own-vote ledger: {{ ledgerEntries.length }} votes recorded.</p>
      </template>
    </LAppShell>
  </div>
</template>
<!--
  Vue style
-->
<style lang="css">
/* The frame carries the viewport minimum, so the shell's own min-h-dvh
   utility must yield below the band: min-height auto restores the
   content-based floor, the shell fills exactly the space left under the
   band on a short page, and a long page still scrolls. The rule is
   unlayered, so it outweighs the layered utility regardless of order. */
.panel-shell {
  min-height: auto;
}
</style>
