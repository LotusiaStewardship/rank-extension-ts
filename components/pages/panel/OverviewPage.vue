<script setup lang="ts">
/**
 * The Overview page (DEV-631): the user's own wallet and votes in one
 * place. Own totals, the own-vote ledger with the revealed aggregate on
 * each row the user's vote created, registration, and wallet health, under
 * the seven-state contract: the ledger region swaps for `LStatePanel` in
 * loading, empty, offline, and error, stale keeps the cached aggregates
 * under a last-sync note, and the offline state carries the notice frame
 * 21 draws beside the standing figures. The unregistered and low-balance
 * notices stand in the shell's band above the nav (DEV-648); the page no
 * longer renders its own copies.
 *
 * No trending, no public ranks, no leaderboards: the ledger is the user's
 * own votes, and the aggregate appears only because the user's own vote
 * created the row. Each row's excerpt and handle link to the voted post
 * on X in a new tab, addressed by the post id.
 */
import { computed, inject, ref, shallowRef, watch } from 'vue'
import type { Ref } from 'vue'
/** Vue components */
import { LInlineNotice, LLink, LSkeleton, LStatePanel } from '@lotusia/ui'
import type { SurfaceStateOrReady } from '@lotusia/ui'
/** Types */
import type { VoteLedgerEntry } from '@/entrypoints/background/stores/vote-ledger'
import type { UIWalletState } from '@/entrypoints/background/stores/wallet'
import type { RankAggregate } from './rank-aggregates'
/** Modules */
import { instanceStore } from '@/entrypoints/background/stores/instance'
import { settingsStore } from '@/entrypoints/background/stores/settings'
import { walletMessaging } from '@/entrypoints/background/messaging'
import { deserialize } from '@/utils/functions'
import { fetchPostAggregate, aggregateFailureKind } from './rank-aggregates'
import {
  resolveOverviewState,
  resolveLedgerRegionState,
  type OverviewFacts,
} from './overview-state'
import {
  aggregateLine,
  formatDateLong,
  formatDateShortWithTime,
  formatXPI,
  percentPositive,
} from './panel-format'
import { useConsolidation } from './use-consolidation'
import PanelMigrationGate from './PanelMigrationGate.vue'
import { usePanelMigrationGate } from './use-migration-gate'
/**
 * Injected shell state
 */
/** The shell's ledger read, in cast order, oldest first */
const ledgerEntries = inject<Ref<VoteLedgerEntry[]>>('vote-ledger-entries')!
/** The shell's wallet state */
const walletState = inject<Ref<UIWalletState | null>>('panel-wallet-state')!
/** The shell's wallet reload, so consolidation and refreshes reflect at once */
const refreshWallet = inject<() => Promise<void>>('panel-refresh-wallet')!
/**
 * Vue refs
 */
/** True until the ledger, registration, and the first aggregate load settle */
const loading = shallowRef(true)
/** Registration state from the instance store */
const registered = shallowRef(false)
/** The instance's creation timestamp, the Member since figure's source */
const instanceCreatedAt = shallowRef('')
/** The current vote amount, in satoshis, from the settings store */
const voteAmountSats = shallowRef('0')
/** The wallet can afford the next vote */
const funded = shallowRef(true)
/** The revealed aggregates per ledger txid, kept across a failed refresh */
const aggregates = ref<Record<string, RankAggregate>>({})
/** How the last aggregate refresh ended */
const refresh = shallowRef<'none' | 'network' | 'api'>('none')
/** Whether the wallet's output set needs consolidating, from the background */
const needsConsolidation = shallowRef(false)
/** The consolidation affordance shared with the Wallet page */
const { consolidating, resultMessage, consolidate } = useConsolidation()
/**
 * The v1 migration gate (DEV-764): the page's wallet, aggregate, and
 * consolidation reads wait for the shared pending condition, and every
 * action re-checks it before operating.
 */
const { gate, canOperate } = usePanelMigrationGate({
  onReady: () => refreshWallet().then(() => load()),
})
/**
 * View computed properties
 */
/** The facts both state resolutions read */
const facts = computed<OverviewFacts>(() => ({
  loading: loading.value,
  hasEntries: ledgerEntries.value.length > 0,
  registered: registered.value,
  funded: funded.value,
  refreshNetworkFailed: refresh.value === 'network',
  refreshApiFailed: refresh.value === 'api',
  hasCachedAggregates: Object.keys(aggregates.value).length > 0,
}))
/** The page's contract state, total over the seven */
const pageState = computed<SurfaceStateOrReady>(() =>
  resolveOverviewState(facts.value),
)
/** The ledger region's contract state */
const ledgerState = computed<SurfaceStateOrReady>(() =>
  resolveLedgerRegionState(facts.value),
)
/** The ledger rows, newest first, with the row's own presentation */
const rows = computed(() =>
  [...ledgerEntries.value].reverse().map(entry => {
    const aggregate = aggregates.value[entry.txid]
    /** The aggregate dot: the target's lean, or none when nothing is revealed */
    let lean: 'positive' | 'negative' | 'none' = 'none'
    if (aggregate) {
      const { votesPositive, votesNegative } = aggregate
      lean =
        votesPositive === 0 && votesNegative === 0
          ? 'none'
          : percentPositive(votesPositive, votesNegative) >= 50
            ? 'positive'
            : 'negative'
    }
    return {
      entry,
      verb: entry.direction === 'positive' ? 'Endorse' : 'Flag',
      isEndorse: entry.direction === 'positive',
      /** The voted post's page on X, addressed by id so no handle is needed */
      postUrl: `https://x.com/i/web/status/${entry.postId}`,
      amount: formatXPI(entry.amountSats),
      date: formatDateShortWithTime(entry.timestamp),
      /** Undefined while the aggregate never loaded; zero counts render their own line */
      aggregateLoaded: aggregate !== undefined,
      line: aggregate
        ? aggregateLine(aggregate.votesPositive, aggregate.votesNegative)
        : 'Aggregate unavailable.',
      lean,
    }
  }),
)
/** The user's own burned total, the sum of the ledger's own amounts */
const burnedXPI = computed(() =>
  formatXPI(
    ledgerEntries.value.reduce((sum, entry) => sum + entry.amountSats, 0),
  ),
)
/** The output count the wallet health sentence reads */
const utxoCount = computed(() => {
  const raw = walletState.value?.utxos
  if (!raw) {
    return null
  }
  try {
    return deserialize(raw).size
  } catch {
    return null
  }
})
/**
 * Functions
 */
/**
 * Load everything the page reads: registration and the vote amount from
 * the stores, the output-needs flag from the background, then the
 * aggregates. Failures log and leave the page's neutral defaults.
 */
async function load(): Promise<void> {
  loading.value = true
  refresh.value = 'none'
  const [instance, voteSats, needs] = await Promise.allSettled([
    instanceStore.getInstance(),
    settingsStore.getVoteAmountSatoshis(),
    walletMessaging.sendMessage('popup:needsUtxoConsolidation', undefined),
  ])
  if (instance.status === 'fulfilled') {
    registered.value = instance.value.registered === true
    instanceCreatedAt.value = String(instance.value.createdAt ?? '')
  } else {
    console.error('overview: failed to read the instance', instance.reason)
  }
  if (voteSats.status === 'fulfilled') {
    voteAmountSats.value = voteSats.value
  } else {
    console.error('overview: failed to read the vote amount', voteSats.reason)
  }
  if (needs.status === 'fulfilled') {
    needsConsolidation.value = needs.value === true
  } else {
    // The background answers undefined while its wallet manager has no
    // runtime; the health block simply does not stand then.
    needsConsolidation.value = false
  }
  updateFunded()
  await loadAggregates()
  loading.value = false
}
/**
 * Fetch each ledger row's revealed aggregate, one request per row, keeping
 * the previous refresh's aggregates for the rows a failed refresh could
 * not renew. Any network failure reads offline; otherwise any API failure
 * reads as its own kind.
 */
async function loadAggregates(): Promise<void> {
  const entries = ledgerEntries.value
  if (entries.length === 0) {
    aggregates.value = {}
    refresh.value = 'none'
    return
  }
  const scriptPayload = walletState.value?.scriptPayload ?? ''
  const results = await Promise.allSettled(
    entries.map(entry =>
      fetchPostAggregate(entry.profileId, entry.postId, scriptPayload),
    ),
  )
  const next: Record<string, RankAggregate> = {}
  let networkFailed = false
  let apiFailed = false
  results.forEach((result, index) => {
    const entry = entries[index]
    if (!entry) {
      return
    }
    if (result.status === 'fulfilled') {
      next[entry.txid] = result.value
    } else if (aggregateFailureKind(result.reason) === 'network') {
      networkFailed = true
    } else {
      apiFailed = true
    }
  })
  if (Object.keys(next).length > 0) {
    aggregates.value = { ...aggregates.value, ...next }
  }
  refresh.value = networkFailed ? 'network' : apiFailed ? 'api' : 'none'
}
/**
 * Re-read the funded fact from the injected wallet state and the loaded
 * vote amount; satoshi strings compare as BigInt so precision survives.
 */
function updateFunded(): void {
  const spendable = walletState.value?.balance.spendable
  if (!spendable) {
    // No wallet state yet cannot mean unfunded; the notice stays quiet.
    funded.value = true
    return
  }
  funded.value = BigInt(spendable) >= BigInt(voteAmountSats.value || '0')
}
/**
 * The Retry action behind the offline and error panels: re-read everything
 * and attempt the aggregates again.
 */
async function retry(): Promise<void> {
  if (!(await canOperate())) {
    return
  }
  await refreshWallet()
  await load()
}
/**
 * Run a consolidation from the health block, then refresh the wallet and
 * the needs flag so the block can stand down.
 */
async function consolidateFromOverview(): Promise<void> {
  if (!(await canOperate())) {
    return
  }
  await consolidate()
  await refreshWallet()
  await load()
}
/** The wallet balance and registration follow the shell's state changes */
watch(
  () => walletState.value?.balance.spendable,
  () => updateFunded(),
)
</script>
<!--
  Vue template
-->
<template>
  <PanelMigrationGate v-if="gate === 'pending'" />
  <div v-else-if="gate === 'ready'" class="flex flex-col gap-[var(--density-section-gap)]">
    <header>
      <h1
        class="font-serif text-[26px] font-medium leading-[1.1] tracking-[-0.015em] text-content"
      >
        Overview
      </h1>
      <p class="text-sm text-content-muted">
        Your wallet and your votes, in one place.
      </p>
    </header>

    <!-- The offline notice frame 21 draws: the figures above stand, the
         ledger region below says why they did not move -->
    <LInlineNotice
      v-if="ledgerState === 'offline'"
      label="Connection"
      eyebrow="Offline"
      tone="warning"
      claim="Showing the figures from your last sync."
    />

    <!-- The joined hairline grid the mockup's stats draw (DEV-651): one
         bordered tile, 1px gaps on --border, raised cells. The upstream
         LStat variant is DEV-655; until it ships this is a local
         composition. -->
    <div
      class="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border"
      data-testid="overview-stats"
    >
      <template v-if="loading">
        <div class="bg-surface-raised px-[11px] py-[9px]" data-testid="overview-stat">
          <LSkeleton class="w-12" />
          <LSkeleton class="mt-1.5 h-[15px] w-20" />
        </div>
        <div class="bg-surface-raised px-[11px] py-[9px]" data-testid="overview-stat">
          <LSkeleton class="w-14" />
          <LSkeleton class="mt-1.5 h-[15px] w-8" />
        </div>
        <div class="bg-surface-raised px-[11px] py-[9px]" data-testid="overview-stat">
          <LSkeleton class="w-16" />
          <LSkeleton class="mt-1.5 h-[15px] w-16" />
        </div>
        <div class="bg-surface-raised px-[11px] py-[9px]" data-testid="overview-stat">
          <LSkeleton class="w-16" />
          <LSkeleton class="mt-1.5 h-[15px] w-24" />
        </div>
      </template>
      <template v-else>
        <div class="grid content-start gap-0.5 bg-surface-raised px-[11px] py-[9px]" data-testid="overview-stat">
          <span class="text-[13px] text-content-muted">Balance</span>
          <span
            data-numeric
            class="whitespace-nowrap font-mono text-lg font-medium leading-[1.18] tracking-[-0.02em] text-content"
          >
            {{ walletState ? formatXPI(walletState.balance.total) : '0' }}
            <span class="text-[13px] font-normal text-content-muted">XPI</span>
          </span>
        </div>
        <div class="grid content-start gap-0.5 bg-surface-raised px-[11px] py-[9px]" data-testid="overview-stat">
          <span class="text-[13px] text-content-muted">Votes cast</span>
          <span
            data-numeric
            class="whitespace-nowrap font-mono text-lg font-medium leading-[1.18] tracking-[-0.02em] text-content"
          >
            {{ ledgerEntries.length.toLocaleString('en-US') }}
          </span>
        </div>
        <div class="grid content-start gap-0.5 bg-surface-raised px-[11px] py-[9px]" data-testid="overview-stat">
          <span class="text-[13px] text-content-muted">Lotus burned</span>
          <span
            data-numeric
            class="whitespace-nowrap font-mono text-lg font-medium leading-[1.18] tracking-[-0.02em] text-content"
          >
            {{ burnedXPI }}
            <span class="text-[13px] font-normal text-content-muted">XPI</span>
          </span>
        </div>
        <div class="grid content-start gap-0.5 bg-surface-raised px-[11px] py-[9px]" data-testid="overview-stat">
          <span class="text-[13px] text-content-muted">Member since</span>
          <span
            v-if="registered && instanceCreatedAt"
            data-numeric
            class="whitespace-nowrap font-mono text-lg font-medium leading-[1.18] tracking-[-0.02em] text-content"
          >
            {{ formatDateLong(instanceCreatedAt) }}
          </span>
          <span v-else class="flex flex-wrap items-baseline gap-x-1.5">
            <span
              data-numeric
              data-testid="member-since-dash"
              class="whitespace-nowrap font-mono text-lg font-medium leading-[1.18] tracking-[-0.02em] text-content-muted"
            >-</span>
            <LLink
              v-if="!registered"
              href="#settings"
              class="text-xs"
              data-testid="member-since-register"
            >Register in Settings</LLink>
          </span>
        </div>
      </template>
    </div>

    <section>
      <div class="flex items-baseline justify-between gap-2">
        <h2 class="text-xs font-semibold text-content">Your votes</h2>
        <span
          v-if="loading"
          class="font-mono text-xs text-content-subtle"
          aria-live="polite"
        >
          Syncing
        </span>
        <span v-else-if="ledgerState === 'stale'" class="font-mono text-xs text-content-subtle">
          From your last sync
        </span>
        <span v-else class="font-mono text-xs text-content-subtle">
          {{ ledgerEntries.length.toLocaleString('en-US') }} cast
        </span>
      </div>

      <LStatePanel
        v-if="ledgerState === 'loading'"
        :state="ledgerState"
        live
        class="mt-2"
      >
        <template #title>Loading your ledger.</template>
        <template #description>
          Wallet, votes, and totals stay on this device.
        </template>
      </LStatePanel>

      <LStatePanel v-else-if="ledgerState === 'empty'" :state="ledgerState" class="mt-2">
        <template #title>No votes yet.</template>
        <template #description>
          Endorse or Flag a post on X to start your ledger.
        </template>
      </LStatePanel>

      <LStatePanel v-else-if="ledgerState === 'offline'" :state="ledgerState" class="mt-2">
        <template #title>Votes not updated.</template>
        <template #description>
          Reconnect to load your ledger. Your votes are unaffected.
        </template>
        <template #action>
          <button
            type="button"
            class="rounded-lg border border-border-strong bg-surface-raised px-3 py-1.5 text-sm font-medium text-primary-text transition-colors hover:bg-surface-sunken disabled:pointer-events-none disabled:opacity-50"
            @click="retry"
          >
            Retry
          </button>
        </template>
      </LStatePanel>

      <LStatePanel v-else-if="ledgerState === 'error'" :state="ledgerState" class="mt-2">
        <template #title>Aggregates failed to load.</template>
        <template #description>
          The rank service returned an error. Your votes are unaffected.
        </template>
        <template #action>
          <button
            type="button"
            class="rounded-lg border border-border-strong bg-surface-raised px-3 py-1.5 text-sm font-medium text-primary-text transition-colors hover:bg-surface-sunken disabled:pointer-events-none disabled:opacity-50"
            @click="retry"
          >
            Retry
          </button>
        </template>
      </LStatePanel>

      <ul v-else-if="rows.length > 0" class="mt-2 divide-y divide-border">
        <li
          v-for="row in rows"
          :key="row.entry.txid"
          class="grid gap-1 py-2"
          data-testid="ledger-row"
        >
          <div class="flex items-center gap-2">
            <span
              data-testid="ledger-row-verb"
              class="rounded-[3px] border border-transparent px-[5px] py-[3px] font-mono text-[13px] font-medium uppercase leading-none tracking-[0.05em]"
              :class="row.isEndorse
                ? 'bg-success/[0.09] text-success'
                : 'bg-danger/[0.09] text-danger'"
            >
              {{ row.verb }}
            </span>
            <span data-numeric class="text-xs text-content">{{ row.amount }} XPI</span>
            <span
              data-numeric
              data-testid="ledger-row-date"
              class="ml-auto whitespace-nowrap text-xs text-content-subtle"
            >{{ row.date }}</span>
          </div>
          <!-- The excerpt and handle are the row's link to the post on X:
               quiet at rest, underlined on hover and keyboard focus -->
          <p class="text-[13px] leading-[1.4] text-content-muted">
            <a
              class="underline-offset-2 hover:underline focus-visible:underline"
              :href="row.postUrl"
              target="_blank"
              rel="noopener noreferrer"
              data-testid="ledger-row-link"
            >
              &ldquo;{{ row.entry.targetExcerpt }}&rdquo;
              <span class="font-mono text-content-subtle">@{{ row.entry.profileId }}</span>
            </a>
          </p>
          <div
            data-testid="ledger-row-aggregate"
            class="flex items-center gap-1.5 font-mono text-[13px] leading-[1.2] text-content-muted"
          >
            <span
              class="inline-block size-1.5 shrink-0 rounded-full"
              :class="row.aggregateLoaded
                ? row.lean === 'positive' ? 'bg-success' : 'bg-danger'
                : 'bg-content-subtle'"
              aria-hidden="true"
            ></span>
            <span class="text-content-muted">{{ row.line }}</span>
          </div>
        </li>
      </ul>
    </section>

    <section
      v-if="!loading && needsConsolidation && utxoCount !== null"
      class="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-[var(--density-row-py)]"
      data-testid="wallet-health"
    >
      <div class="min-w-0">
        <p
          class="mb-[3px] mt-0 font-mono text-[13px] font-medium leading-[1.3] tracking-[0.06em] text-content-subtle uppercase"
        >
          Wallet health
        </p>
        <p class="text-sm text-content-muted">
          <span data-numeric class="font-mono font-semibold text-content">{{ utxoCount }}</span>
          outputs. Combining them once makes every vote cheaper to spend.
        </p>
      </div>
      <button
        type="button"
        :disabled="consolidating"
        class="shrink-0 rounded-lg border border-border-strong bg-surface-raised px-3 py-1.5 text-xs font-medium text-content transition-colors hover:bg-surface-sunken disabled:pointer-events-none disabled:opacity-50"
        @click="consolidateFromOverview"
      >
        {{ consolidating ? 'Consolidating...' : 'Consolidate' }}
      </button>
    </section>
    <p
      v-if="!loading && needsConsolidation && resultMessage"
      class="text-sm text-content-muted"
      role="status"
    >
      {{ resultMessage }}
    </p>
  </div>
</template>
<!--
  Vue style
-->
<style lang="css"></style>
