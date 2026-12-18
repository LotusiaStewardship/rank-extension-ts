<script setup lang="ts">
/**
 * The Wallet page (DEV-631): the balance hero with the address, its QR,
 * and copy; the Receive and Give forms; the consolidation card; and the
 * known-transactions empty state. The forms reuse the popup Give rules so
 * the two surfaces cannot disagree about what a valid send is.
 *
 * The QR resolves its module and background inks from the theme's tokens
 * and re-resolves when the mode class changes, so it stays scannable in
 * both modes without hard-coding a palette.
 */
import { computed, inject, onBeforeUnmount, onMounted, shallowRef, watchEffect } from 'vue'
import type { Ref } from 'vue'
/** Vue components */
import { LCard, LLink, LStatePanel } from '@lotusia/ui'
import QRCode from 'qrcode-vue3'
/** Types */
import type { UIWalletState } from '@/entrypoints/background/stores/wallet'
/** Modules */
import { walletMessaging } from '@/entrypoints/background/messaging'
import { WalletTools } from '@/entrypoints/background/modules/wallet'
import { deserialize, isSha256, toSatoshiUnits } from '@/utils/functions'
import { friendlyNodeReason } from '@/utils/error-codes'
import { DEFAULT_EXPLORER_URL } from '@/utils/constants'
import {
  evaluateGiveAddress,
  evaluateGiveAmount,
  type FieldStatus,
} from '@/entrypoints/popup/give-form'
import { formatXPI, shortAddress } from './panel-format'
import { useConsolidation } from './use-consolidation'
import PanelMigrationGate from './PanelMigrationGate.vue'
import { usePanelMigrationGate } from './use-migration-gate'
/**
 * Injected shell state
 */
/** The shell's wallet state */
const walletState = inject<Ref<UIWalletState | null>>('panel-wallet-state')!
/** The shell's wallet reload, so a send's balance change reflects at once */
const refreshWallet = inject<() => Promise<void>>('panel-refresh-wallet')!
/**
 * Vue refs
 */
/** The receive request's optional amount, in XPI, as typed */
const requestAmount = shallowRef('')
/** Copy confirmations, keyed by what was copied */
const copied = shallowRef('')
/** The Give form's fields */
const outAddress = shallowRef('')
const outValue = shallowRef('')
/** The Give outcome */
const giveTxid = shallowRef<string | null>(null)
const giveError = shallowRef('')
const processing = shallowRef(false)
/** Whether the wallet's output set needs consolidating, from the background */
const needsConsolidation = shallowRef(false)
/** The QR's resolved inks, from the theme's tokens */
const qrInk = shallowRef('#000000')
const qrSurface = shallowRef('#ffffff')
/** The mode-class observer, removed before the panel document unmounts */
let modeObserver: MutationObserver | undefined
/** The consolidation affordance shared with the Overview page */
const { consolidating, resultMessage, consolidationError, consolidate } =
  useConsolidation()
/**
 * The v1 migration gate (DEV-764): the consolidation read waits for the
 * shared pending condition, and every wallet action re-checks it before
 * messaging the background.
 */
const { gate, canOperate } = usePanelMigrationGate({
  onReady: loadConsolidationNeed,
})
/**
 * View computed properties
 */
/** The spendable balance in satoshis, or zero without wallet state */
const spendableSats = computed(() => walletState.value?.balance.spendable ?? '0')
/** The hero balance figure, grouped */
const balanceXPI = computed(() => formatXPI(walletState.value?.balance.total ?? '0'))
/** The address, shortened for display */
const shortAddr = computed(() => shortAddress(walletState.value?.address ?? ''))
/** The address is present, the hero's and forms' gate */
const hasAddress = computed(() => (walletState.value?.address ?? '') !== '')
/** The wallet has nothing spendable, which replaces the Give form */
const isEmptyWallet = computed(() => BigInt(spendableSats.value) === 0n)
/** The request amount as a positive XPI figure, or empty when unusable */
const usableRequestAmount = computed(() => {
  const amount = Number(requestAmount.value)
  return requestAmount.value.trim().length > 0 && Number.isFinite(amount) && amount > 0
    ? amount.toLocaleString('en-US', { maximumFractionDigits: 6 })
    : ''
})
/** The Give error's friendly line (DEV-646); the raw reason stays under Details */
const friendlyGiveError = computed(() => friendlyNodeReason(giveError.value))
/** The Give amount field's validation, truncating overlong fractions in place */
const outValueStatus = shallowRef<FieldStatus>(undefined)
watchEffect(() => {
  const { status, value } = evaluateGiveAmount(outValue.value, spendableSats.value)
  if (value !== outValue.value) {
    outValue.value = value
  }
  outValueStatus.value = status
})
/** The Give address field's validation */
const outAddressStatus = computed<FieldStatus>(() =>
  evaluateGiveAddress(outAddress.value, candidate =>
    WalletTools.isValidAddress(candidate),
  ),
)
/** The Give button stands only on a valid form */
const canGive = computed(
  () =>
    outAddressStatus.value === 'success' &&
    outValueStatus.value === 'success' &&
    !processing.value,
)
/** The Give button's label carries the amount, the design's shape */
const giveLabel = computed(() =>
  outValueStatus.value === 'success' ? `Give ${outValue.value} XPI` : 'Give',
)
/** The consolidation sentence carries the output count */
const utxoCount = computed<number | null>(() => {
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
 * Vue lifecycle hooks
 */
onMounted(() => {
  resolveQrInks()
  // The mode toggle writes the root classes; re-resolve the QR inks on change
  modeObserver = new MutationObserver(resolveQrInks)
  modeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class'],
  })
})
onBeforeUnmount(() => {
  modeObserver?.disconnect()
})
/**
 * Functions
 */
/**
 * Resolve the QR's inks from the theme's content and surface tokens, so
 * the code follows the mode instead of pinning a palette.
 */
function resolveQrInks(): void {
  const styles = getComputedStyle(document.documentElement)
  const content = styles.getPropertyValue('--content').trim()
  const surface = styles.getPropertyValue('--surface').trim()
  if (content) {
    qrInk.value = content
  }
  if (surface) {
    qrSurface.value = surface
  }
}
/**
 * Read whether the wallet's output set needs consolidating; a failed read
 * leaves the card's consolidated status line.
 */
async function loadConsolidationNeed(): Promise<void> {
  try {
    needsConsolidation.value =
      (await walletMessaging.sendMessage(
        'popup:needsUtxoConsolidation',
        undefined,
      )) === true
  } catch (e) {
    // No wallet runtime yet; the card keeps its consolidated status line.
    console.error('wallet: failed to read the consolidation need', e)
    needsConsolidation.value = false
  }
}
/**
 * Copy the receive address, with the requested amount when one stands.
 * @param withAmount - True for the Copy request button, false for the bare address
 */
async function copyAddress(withAmount: boolean): Promise<void> {
  if (!(await canOperate())) {
    return
  }
  const address = walletState.value?.address ?? ''
  if (!address) {
    return
  }
  const text =
    withAmount && usableRequestAmount.value
      ? `Send ${usableRequestAmount.value} XPI to ${address}`
      : address
  try {
    await navigator.clipboard.writeText(text)
    copied.value = withAmount ? 'Request copied.' : 'Address copied.'
    setTimeout(() => {
      copied.value = ''
    }, 2000)
  } catch (e) {
    console.error('wallet: failed to copy the address', e)
  }
}
/**
 * Send the Give form's amount to its address; the background answers a
 * txid on success and an error string otherwise.
 */
async function giveLotus(): Promise<void> {
  if (!(await canOperate())) {
    return
  }
  giveTxid.value = null
  giveError.value = ''
  processing.value = true
  try {
    const answer = await walletMessaging.sendMessage('popup:sendLotus', {
      outAddress: outAddress.value,
      outValue: toSatoshiUnits(outValue.value),
    })
    if (!isSha256(answer)) {
      giveError.value = answer
    } else {
      giveTxid.value = answer
      outAddress.value = ''
      outValue.value = ''
    }
  } catch (e) {
    console.error('wallet: the send failed', e)
    // store the raw text; the render reduces it through friendlyNodeReason
    giveError.value = e instanceof Error ? e.message : String(e)
  }
  processing.value = false
  await refreshWallet()
}
/**
 * Run a consolidation from the card, then refresh the wallet and the
 * needs flag so the card can stand down.
 */
async function consolidateFromWallet(): Promise<void> {
  if (!(await canOperate())) {
    return
  }
  await consolidate()
  await refreshWallet()
  await loadConsolidationNeed()
}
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
        Wallet
      </h1>
    </header>

    <section class="rounded-xl border border-border bg-surface-raised px-4 py-[var(--density-row-py)]">
      <div class="flex items-start justify-between gap-4">
        <div class="min-w-0">
          <p
            class="font-mono text-[13px] font-medium leading-[1.3] tracking-[0.06em] text-content-subtle uppercase"
          >
            Your wallet
          </p>
          <p class="mt-1 flex items-baseline gap-1.5">
            <span
              data-numeric
              data-testid="wallet-balance-figure"
              class="font-mono text-3xl font-medium leading-[1.05] tracking-[-0.03em] text-content tabular-nums"
            >
              {{ balanceXPI }}
            </span>
            <span class="text-xs text-content-muted">XPI</span>
          </p>
          <div v-if="hasAddress" class="mt-1 flex items-center gap-1.5">
            <span class="min-w-0 truncate font-mono text-xs text-content-muted">{{ shortAddr }}</span>
            <button
              type="button"
              class="rounded border-0 bg-transparent p-1 text-content-muted transition-colors hover:text-content"
              aria-label="Copy wallet address"
              @click="copyAddress(false)"
            >
              <svg
                class="h-4 w-4"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                stroke-width="1.4"
                aria-hidden="true"
              >
                <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
                <path d="M10.5 3.5v-1a1 1 0 0 0-1-1h-7a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h1" />
              </svg>
            </button>
          </div>
          <p v-if="copied" class="mt-1 text-xs text-success" role="status">{{ copied }}</p>
        </div>
        <Suspense v-if="hasAddress">
          <QRCode
            :value="walletState?.address ?? ''"
            :width="104"
            :height="104"
            :margin="1"
            :qr-options="{ typeNumber: 0, mode: 'Byte', errorCorrectionLevel: 'M' }"
            :dots-options="{ type: 'square', color: qrInk }"
            :background-options="{ color: qrSurface }"
            :corners-square-options="{ type: 'square', color: qrInk }"
            :corners-dot-options="{ type: 'square', color: qrInk }"
            role="img"
            aria-label="Receive address QR"
          />
          <template #fallback>
            <span
              class="inline-block size-[104px] rounded bg-surface-sunken"
              aria-hidden="true"
            ></span>
          </template>
        </Suspense>
      </div>
    </section>

    <LCard padding="sm">
      <div class="mb-1.5 flex items-baseline justify-between gap-2">
        <h2 class="text-xs font-semibold text-content">Receive</h2>
        <span
          class="font-mono text-[13px] font-medium leading-[1.3] tracking-[0.06em] text-content-subtle uppercase"
        >
          Optional amount
        </span>
      </div>
      <div class="flex items-end gap-2">
        <label class="min-w-0 flex-1">
          <span class="mb-1 block text-xs text-content-muted">Request amount</span>
          <span class="flex h-8 items-center gap-1.5 rounded-md border border-border-strong bg-surface-raised px-2">
            <input
              v-model="requestAmount"
              type="text"
              inputmode="decimal"
              data-numeric
              class="min-w-0 flex-1 border-0 bg-transparent font-mono text-[13px] text-content outline-none"
            />
            <span class="text-xs text-content-muted">XPI</span>
          </span>
        </label>
        <button
          type="button"
          :disabled="!hasAddress"
          class="shrink-0 rounded-lg border border-border-strong bg-surface-raised px-3 py-1.5 text-xs font-medium text-content transition-colors hover:bg-surface-sunken disabled:pointer-events-none disabled:opacity-50"
          @click="copyAddress(true)"
        >
          Copy request
        </button>
      </div>
      <p class="mt-1 text-xs text-content-muted">
        With an amount, the copy asks for it; without one, just your address.
      </p>
    </LCard>

    <LCard padding="sm">
      <div class="mb-1.5 flex items-baseline justify-between gap-2">
        <h2 class="text-xs font-semibold text-content">Give</h2>
        <span
          class="font-mono text-[13px] font-medium leading-[1.3] tracking-[0.06em] text-content-subtle uppercase"
        >
          On chain
        </span>
      </div>
      <LStatePanel v-if="isEmptyWallet" state="insufficient-funds">
        <template #title>Nothing to give yet.</template>
        <template #description>
          Your wallet has no spendable Lotus. Receive Lotus to give again.
        </template>
      </LStatePanel>
      <form v-else class="grid gap-2" @submit.prevent="giveLotus">
        <div class="grid gap-2 sm:grid-cols-2">
          <label class="min-w-0">
            <span class="mb-1 block text-xs text-content-muted">To address</span>
            <input
              v-model="outAddress"
              type="text"
              spellcheck="false"
              :disabled="processing"
              class="h-8 w-full rounded-md border bg-surface-raised px-2 font-mono text-[13px] text-content outline-none disabled:opacity-50"
              :class="outAddressStatus === 'success'
                ? 'border-success'
                : outAddressStatus === 'error'
                  ? 'border-danger'
                  : 'border-border-strong'"
            />
          </label>
          <label class="min-w-0">
            <span class="mb-1 block text-xs text-content-muted">Amount</span>
            <span
              class="flex h-8 items-center gap-1.5 rounded-md border bg-surface-raised px-2 disabled:opacity-50"
              :class="outValueStatus === 'success'
                ? 'border-success'
                : outValueStatus === 'error'
                  ? 'border-danger'
                  : 'border-border-strong'"
            >
              <input
                v-model="outValue"
                type="text"
                inputmode="decimal"
                data-numeric
                :disabled="processing"
                class="min-w-0 flex-1 border-0 bg-transparent font-mono text-[13px] text-content outline-none"
              />
              <span class="text-xs text-content-muted">XPI</span>
            </span>
          </label>
        </div>
        <p class="text-xs text-content-muted">Sending is final. There is no undo.</p>
        <button
          type="submit"
          :disabled="!canGive"
          class="min-h-10 rounded-lg bg-primary px-3 text-sm font-medium text-on-primary transition-colors hover:bg-primary-hover disabled:pointer-events-none disabled:opacity-50"
        >
          {{ giveLabel }}
        </button>
        <div v-if="giveError" class="grid gap-1" role="alert">
          <p class="text-xs text-danger">{{ friendlyGiveError }}</p>
          <details v-if="giveError !== friendlyGiveError" class="text-xs">
            <summary class="cursor-pointer text-content-muted">Details</summary>
            <p class="mt-1 text-content-muted">{{ giveError }}</p>
          </details>
        </div>
        <p v-if="giveTxid" class="text-xs text-content-muted" role="status">
          Sent.
          <LLink :href="`${DEFAULT_EXPLORER_URL}/tx/${giveTxid}`" external>View on the explorer</LLink>
        </p>
      </form>
    </LCard>

    <LCard padding="sm" data-testid="consolidation-card">
      <div class="mb-1 flex items-center justify-between gap-2">
        <h2 class="text-xs font-semibold text-content">Consolidation</h2>
        <button
          v-if="needsConsolidation"
          type="button"
          :disabled="consolidating"
          class="rounded-lg border border-border-strong bg-surface-raised px-3 py-1.5 text-xs font-medium text-content transition-colors hover:bg-surface-sunken disabled:pointer-events-none disabled:opacity-50"
          @click="consolidateFromWallet"
        >
          {{ consolidating ? 'Consolidating...' : 'Consolidate' }}
        </button>
      </div>
      <p class="text-sm text-content-muted">
        <template v-if="needsConsolidation && utxoCount !== null">
          <span data-numeric class="font-mono font-semibold text-content">{{ utxoCount }}</span>
          outputs. Combining them once makes each vote cheaper to spend.
        </template>
        <template v-else>Your output set is already consolidated.</template>
      </p>
      <p
        v-if="resultMessage && !consolidationError"
        class="mt-1 text-xs text-content-muted"
        role="status"
      >
        {{ resultMessage }}
      </p>
      <div v-if="consolidationError" class="mt-1 grid gap-1" role="alert">
        <p class="text-xs text-danger">{{ resultMessage }}</p>
        <details class="text-xs">
          <summary class="cursor-pointer text-content-muted">Details</summary>
          <p class="mt-1 text-content-muted">{{ consolidationError }}</p>
        </details>
      </div>
    </LCard>

    <section>
      <div class="flex items-baseline justify-between gap-2">
        <h2 class="text-xs font-semibold text-content">Recent transactions</h2>
        <LLink :href="DEFAULT_EXPLORER_URL" external>Explorer</LLink>
      </div>
      <LStatePanel class="mt-2" state="empty">
        <template #title>No transactions yet.</template>
        <template #description>
          Known sends, receives, and consolidations appear here.
        </template>
      </LStatePanel>
    </section>
  </div>
</template>
<!--
  Vue style
-->
<style lang="css"></style>
