<script setup lang="ts">
/**
 * The side panel shell (DEV-629): LAppShell's responsive behavior is the
 * shell. The nav sits above LAppShell's `md` breakpoint at the panel's
 * widths (400 and 600), so it renders as the horizontal strip and never as
 * a sidebar. The four pages are placeholders; the workspace build-out
 * replaces them.
 *
 * Vue components
 */
import {
  LAppShell,
  LContainer,
  LInlineNotice,
  type AppShellNavItem,
} from '@lotusia/ui'
import PanelPlaceholder from '@/components/pages/panel/PanelPlaceholder.vue'
/** Types */
import type { VoteLedgerEntry } from '@/entrypoints/background/stores/vote-ledger'
/** Modules */
import { panelMessaging } from '@/entrypoints/background/messaging'
import logoUrl from '~/assets/Lotusia-Logo.png'
/**
 * Local types
 */
type PanelPage = 'home' | 'receive' | 'give' | 'settings'
/**
 * Constants
 */
/** The four shell pages, in nav order */
const PANEL_PAGES: Array<{ page: PanelPage; label: string }> = [
  { page: 'home', label: 'Home' },
  { page: 'receive', label: 'Receive' },
  { page: 'give', label: 'Give' },
  { page: 'settings', label: 'Settings' },
]
/** The user's own votes, read through the background's ledger store */
const ledgerEntries = shallowRef<VoteLedgerEntry[]>([])
/** Which shell page is active */
const activePage = shallowRef<PanelPage>('home')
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
/** The active page's label, for the placeholder's title */
const activeLabel = computed(
  () => PANEL_PAGES.find(({ page }) => page === activePage.value)?.label ?? '',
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
})
onBeforeUnmount(() => {
  window.removeEventListener('hashchange', applyHash)
})
/**
 * Functions
 */
/** The nav anchors carry the page in the hash; no router sits under the shell */
function applyHash(): void {
  const page = window.location.hash.slice(1) as PanelPage
  activePage.value =
    PANEL_PAGES.find(({ page: known }) => known === page)?.page ?? 'home'
}
/**
 * Vue prop drilling
 */
/** Later panel pages read the ledger through this provide */
provide('vote-ledger-entries', ledgerEntries)
</script>
<!--
  Vue template
-->
<template>
  <LAppShell :nav="nav">
    <template #brand>
      <img :src="logoUrl" alt="" class="w-28" />
    </template>
    <LContainer width="app">
      <div class="flex flex-col gap-[var(--density-section-gap)]">
        <LInlineNotice
          label="Workspace notice"
          eyebrow="WORKSPACE BASE"
          claim="This panel is the workspace shell. Its pages arrive with the workspace build-out."
        />
        <PanelPlaceholder :page-label="activeLabel" />
      </div>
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
