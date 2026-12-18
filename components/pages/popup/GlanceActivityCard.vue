<script lang="ts" setup>
/**
 * The glance activity card (DEV-632, DEV-766): the user's own totals as a
 * key/value ledger, never a chart and never a rank. Votes cast and Lotus
 * burned come from the local own-vote ledger; the backend stats summary
 * only supplies the Member since date, and while that request is
 * unavailable the date renders a quiet placeholder rather than a zero or
 * "Not yet"; a ready summary with no entry in the window renders "Not yet".
 * The four states stay coherent: loading skeleton, ready rows
 * or the ledger-keyed empty state, and the backend stats failure panel
 * for offline or error with its retry affordance, while the local ledger
 * totals keep standing beside it.
 */
/** Vue components */
import { LCard, LEmptyState, LErrorState, LKeyValue, LSkeleton } from '@lotusia/ui'
/** Vue */
import { computed } from 'vue'
/** Types */
import type { VoteLedgerEntry } from '@/entrypoints/background/stores/vote-ledger'
import type { GlanceStats, StatsStatus } from '@/entrypoints/popup/glance'
/** Modules */
import {
  formatMemberSinceFigure,
  summarizeLedger,
  toXpiFigure,
} from '@/entrypoints/popup/glance'
/**
 * Vue properties
 */
const props = defineProps<{
  /** The backend stats lifecycle; drives Member since and the failure panel */
  status: StatsStatus
  /** The backend wallet summary; null until the first success */
  stats: GlanceStats | null
  /** The local own-vote ledger entries; null until the read settles */
  entries: VoteLedgerEntry[] | null
}>()
/**
 * Vue emits
 */
const emit = defineEmits(['retry'])
/**
 * Computed properties
 */
/** The settled local ledger entries, empty while the read is pending */
const ledgerEntries = computed(() => props.entries ?? [])
/** The local ledger totals: votes cast and Lotus burned */
const totals = computed(() => summarizeLedger(ledgerEntries.value))
/** True while the local ledger or the first backend stats read is loading */
const loading = computed(
  () => props.entries === null || props.status === 'loading',
)
/** True while the backend stats request is offline or failed */
const statsUnavailable = computed(
  () => props.status === 'offline' || props.status === 'error',
)
/** The ledger rows, terms and figures as data; only figures get tabular figures */
const activityItems = computed(() => [
  {
    term: 'Votes cast',
    description: totals.value.votesCast.toLocaleString('en-US'),
    numeric: true,
  },
  {
    term: 'Lotus burned',
    description: `${toXpiFigure(totals.value.burnedSats)} XPI`,
    numeric: true,
  },
  {
    term: 'Member since',
    description: formatMemberSinceFigure(props.status, props.stats?.firstSeen),
  },
])
</script>
<!--
  Vue template
-->
<template>
  <LCard as="section">
    <div class="mb-1.5 flex items-baseline justify-between gap-2.5">
      <h3 class="text-xs font-semibold text-content">Your activity</h3>
    </div>
    <LSkeleton v-if="loading" :rows="3" />
    <template v-else>
      <LEmptyState v-if="ledgerEntries.length === 0">
        <template #title>No votes yet.</template>
        <template #description>
          Votes you cast on X appear here with the Lotus they burned.
        </template>
      </LEmptyState>
      <LKeyValue v-else :items="activityItems" />
      <LErrorState v-if="statsUnavailable" class="mt-2">
        <template #title>Stats unavailable</template>
        <template #description>
          Your wallet is unaffected. Nothing was spent.
        </template>
        <template #action>
          <button
            type="button"
            class="mt-1.5 inline-flex min-h-[34px] items-center justify-center rounded-md border border-border-strong bg-surface-raised px-3 text-xs font-medium text-content transition-colors hover:border-content-muted"
            @click="emit('retry')"
          >
            Retry
          </button>
        </template>
      </LErrorState>
    </template>
  </LCard>
</template>
<!--
  Vue style
-->
<style lang="css"></style>
