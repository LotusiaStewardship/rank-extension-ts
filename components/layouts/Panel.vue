<script setup lang="ts">
/**
 * The side panel shell (DEV-631): LAppShell's responsive behavior is the
 * shell, and the nav stays the horizontal strip at the panel's widths (400
 * and 600), below the shell's md breakpoint; no sidebar. Four destinations,
 * Overview first: Overview, Wallet, Curation, Settings. The shell owns the
 * two whole-panel reads, the own-vote ledger and the wallet state, and
 * provides both to the pages; each page loads only what it alone needs.
 *
 * Vue components
 */
import {
  LAppShell,
  LContainer,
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
/** The balance storage watcher, removed before the panel document unmounts */
let balanceUnwatch: Unwatch | undefined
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
  <LAppShell :nav="nav">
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
</template>
<!--
  Vue style
-->
<style lang="css"></style>
