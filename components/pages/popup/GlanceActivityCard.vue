<script lang="ts" setup>
/**
 * The glance activity card (DEV-632): the user's own totals as a
 * key/value ledger, never a chart and never a rank. The four states:
 * loading (skeleton), ready (the ledger, or the no-votes empty state),
 * and the shared failure panel for offline and stats errors, with a
 * retry affordance.
 */
/** Vue components */
import { LCard, LEmptyState, LErrorState, LKeyValue, LSkeleton } from '@lotusia/ui'
/** Modules */
import { formatMemberSince, toXpiFigure } from '@/entrypoints/popup/glance'
import type { GlanceStats, StatsStatus } from '@/entrypoints/popup/glance'
/**
 * Vue properties
 */
const props = defineProps<{
  /** The stats area lifecycle */
  status: StatsStatus
  /** The wallet activity summary; null until the first success */
  stats: GlanceStats | null
}>()
/**
 * Vue emits
 */
const emit = defineEmits(['retry'])
/**
 * Computed properties
 */
/** The ledger rows, terms and figures as data; only figures get tabular figures */
const activityItems = computed(() => [
  {
    term: 'Votes cast',
    description: (props.stats?.totalVotes ?? 0).toLocaleString('en-US'),
    numeric: true,
  },
  {
    term: 'Lotus burned',
    description: `${toXpiFigure(props.stats?.totalSats ?? 0)} XPI`,
    numeric: true,
  },
  {
    term: 'Member since',
    description: formatMemberSince(props.stats?.firstSeen),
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
    <LSkeleton v-if="props.status === 'loading'" :rows="3" />
    <LErrorState v-else-if="props.status === 'offline' || props.status === 'error'">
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
    <LEmptyState v-else-if="!props.stats?.totalVotes">
      <template #title>No votes yet.</template>
      <template #description>
        Votes you cast on X appear here with the Lotus they burned.
      </template>
    </LEmptyState>
    <LKeyValue v-else :items="activityItems" />
  </LCard>
</template>
<!--
  Vue style
-->
<style lang="css"></style>
