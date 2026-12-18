<script lang="ts" setup>
/**
 * The v1 migration gate screen (DEV-670): the one screen an upgrading v1
 * user sees before anything else. It gates the popup entirely: no back
 * link, no tabs, one Continue that writes the marker only and never
 * routes through `popup:initializeWallet`, so a failure leaves the v1
 * data untouched and the recovery phrase import path stays available.
 * A successful continue hands off to the glance directly; the backup
 * flag stays false so the glance's reminder nudge still stands. The four
 * states follow the approved frames: detected, migrating, done, failed.
 */
/** Vue components */
import { LBadge, LCard, LInlineNotice, LLink } from '@lotusia/ui'
/** Vue APIs (explicit: this screen renders under plain vitest too) */
import { computed, onBeforeUnmount, shallowRef } from 'vue'
/** Types */
import type { MigrationSummary } from '@/entrypoints/background/modules/migration'
/** Modules */
import { migrationStore } from '@/entrypoints/background/stores/migration'
import { toXpiFigure } from '@/entrypoints/popup/glance'
import {
  MIGRATION_DONE_DELAY_MS,
  migrationSummaryRows,
  type MigrationStatus,
} from './state'
/**
 * Vue properties
 */
const props = defineProps<{
  /** The read-only v1 wallet values the screen summarizes */
  summary: MigrationSummary
}>()
/**
 * Vue emits
 */
const emit = defineEmits<{
  /** The migration finished; the popup opens the glance directly */
  complete: []
  /** The user chose the recovery phrase import path after a failure */
  import: []
}>()
/**
 * Vue refs
 */
/** Which of the four migration states the screen renders */
const status = shallowRef<MigrationStatus>('detected')
/** The done handoff timer, cleared when the popup closes first */
let doneTimer: ReturnType<typeof setTimeout> | undefined
/**
 * View computed properties
 */
/** True on the done frame, which hands off to the glance */
const isDone = computed(() => status.value === 'done')
/** The serif title for the current state */
const title = computed(() =>
  isDone.value ? 'Your wallet is ready.' : 'A v1 wallet was found.',
)
/** The quiet lede for the current state */
const lede = computed(() =>
  isDone.value
    ? 'Your v1 wallet is now in this extension. Nothing was spent and nothing was sent.'
    : 'It moves into this extension. Nothing is spent, nothing is sent, and the v1 data stays where it is.',
)
/** The card's mono kicker: what moves while the gate stands, what moved once done */
const cardEyebrow = computed(() => (isDone.value ? 'Moved' : 'What moves'))
/** The summary rows for the current state */
const rows = computed(() => migrationSummaryRows(props.summary, status.value))
/** The stored balance as the grouped XPI figure the header badge shows once done */
const balanceFigure = computed(() => toXpiFigure(props.summary.totalBalance))
/**
 * Functions
 */
/**
 * Write the migration marker only, then hand off to the glance. A failed
 * marker write shows the failed state; the v1 keys and the backup flag
 * stay untouched, and the import link remains available.
 */
async function continueMigration(): Promise<void> {
  if (status.value === 'migrating') {
    return
  }
  status.value = 'migrating'
  try {
    await migrationStore.setCompleted(true)
  } catch (e) {
    console.error('migration: the marker could not be written', e)
    status.value = 'failed'
    return
  }
  status.value = 'done'
  if (doneTimer !== undefined) {
    clearTimeout(doneTimer)
  }
  doneTimer = setTimeout(() => {
    doneTimer = undefined
    emit('complete')
  }, MIGRATION_DONE_DELAY_MS)
}
/**
 * Vue lifecycle hooks
 */
onBeforeUnmount(() => {
  if (doneTimer !== undefined) {
    clearTimeout(doneTimer)
  }
})
</script>
<!--
  Vue template
-->
<template>
  <div class="grid h-full min-h-0 grow grid-rows-[auto_minmax(0,1fr)]">
    <header
      class="flex h-13 shrink-0 items-center justify-between gap-2.5 border-b border-border px-3.5"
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
      <LBadge
        v-if="isDone"
        data-testid="migration-balance"
        class="font-mono tabular-nums"
        data-numeric
      >
        {{ balanceFigure }} XPI
      </LBadge>
      <LBadge
        v-else
        data-testid="migration-balance"
        class="font-mono tabular-nums"
        data-numeric
      >
        <span aria-hidden="true">-</span>
        <span class="sr-only">No balance yet</span>
      </LBadge>
    </header>
    <main class="hidden-scrollbar min-h-0 overflow-y-auto px-3.5 py-2">
      <h1
        data-testid="migration-title"
        class="mb-3 font-serif text-2xl font-medium leading-[1.1] tracking-[-0.015em] text-content"
      >
        {{ title }}
      </h1>
      <p
        data-testid="migration-lede"
        class="mt-1.5 text-xs leading-[1.5] text-content-muted"
      >
        {{ lede }}
      </p>
      <LCard
        as="section"
        data-testid="migration-summary-card"
        :aria-busy="status === 'migrating' ? 'true' : undefined"
        class="mt-3"
      >
        <p
          class="m-0 font-mono text-xs font-medium uppercase leading-[1.3] tracking-[0.06em] text-content-subtle"
        >
          {{ cardEyebrow }}
        </p>
        <dl class="m-0 mt-1 grid" data-testid="migration-summary-rows">
          <div
            v-for="row in rows"
            :key="row.term"
            class="flex items-baseline justify-between gap-3 border-t border-border py-1.5 first:border-t-0 first:pt-0.5"
          >
            <dt class="text-xs text-content-muted">{{ row.term }}</dt>
            <dd
              class="m-0 text-right font-mono text-sm leading-[1.3]"
              :class="row.tone === 'success' ? 'text-success' : 'text-content'"
              :data-numeric="row.numeric ? '' : undefined"
            >
              {{ row.value }}
              <span
                v-if="row.subline"
                class="mt-0.5 block font-mono text-xs font-normal text-content-subtle"
              >
                {{ row.subline }}
              </span>
            </dd>
          </div>
        </dl>
        <p class="mb-0 mt-2.5 text-xs leading-[1.4] text-content-muted">
          New settings start at their defaults.
        </p>
      </LCard>
      <template v-if="status === 'detected'">
        <button
          type="button"
          data-testid="migration-continue"
          class="mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-md bg-primary px-3 text-[16px] font-medium text-on-primary transition-colors hover:bg-primary-hover"
          @click="continueMigration"
        >
          Continue
        </button>
        <p class="mb-0 mt-2 text-xs leading-[1.4] text-content-muted">
          The old extension data is left untouched.
        </p>
      </template>
      <template v-else-if="status === 'migrating'">
        <button
          type="button"
          data-testid="migration-continue"
          disabled
          class="mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-md bg-primary px-3 text-[16px] font-medium text-on-primary transition-colors hover:bg-primary-hover disabled:pointer-events-none disabled:bg-border disabled:text-content-subtle"
        >
          Migrating
        </button>
        <p
          data-testid="migration-migrating-status"
          class="mb-0 mt-2 flex items-center gap-1.5 font-mono text-xs leading-[1.35] text-content-muted"
          role="status"
          aria-live="polite"
        >
          <svg
            class="size-[13px] flex-none"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            aria-hidden="true"
          >
            <circle cx="8" cy="8" r="5.6" stroke-dasharray="27 8" />
          </svg>
          Migrating your wallet. Nothing is spent.
        </p>
        <div
          data-testid="migration-progress"
          class="mt-2 h-0.5 overflow-hidden rounded-[1px] bg-border"
          aria-hidden="true"
        >
          <i class="block h-full w-[38%] bg-content-subtle"></i>
        </div>
        <p class="mb-0 mt-2 text-xs leading-[1.4] text-content-muted">
          The old extension data is left untouched.
        </p>
      </template>
      <template v-else-if="status === 'done'">
        <p
          data-testid="migration-done-status"
          class="mb-0 mt-2 flex items-center gap-1.5 font-mono text-xs leading-[1.35] text-success"
          role="status"
          aria-live="polite"
        >
          <svg
            class="size-[13px] flex-none"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            aria-hidden="true"
          >
            <path d="M3 8.5l3 3 7-7" />
          </svg>
          Ready. Opening the glance.
        </p>
        <div
          data-testid="migration-progress"
          class="mt-2 h-0.5 overflow-hidden rounded-[1px] bg-border"
          aria-hidden="true"
        >
          <i class="block h-full w-[72%] bg-content-subtle"></i>
        </div>
      </template>
      <template v-else>
        <LInlineNotice
          tone="warning"
          label="Migration failed"
          eyebrow="Migration failed"
          claim="Nothing was changed. Your v1 wallet is untouched."
          role="alert"
          data-testid="migration-failed-notice"
          class="mt-3"
        >
          <template #cta>
            <div class="flex flex-wrap items-center gap-3">
              <button
                type="button"
                data-testid="migration-retry"
                class="inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-3 text-[16px] font-medium text-on-primary transition-colors hover:bg-primary-hover"
                @click="continueMigration"
              >
                Retry
              </button>
              <LLink
                href="#import"
                data-testid="migration-import-link"
                class="inline-flex min-h-11 items-center"
                @click.prevent="emit('import')"
              >
                Import from the recovery phrase
              </LLink>
            </div>
          </template>
        </LInlineNotice>
      </template>
    </main>
  </div>
</template>
<!--
  Vue style
-->
<style lang="css"></style>
