<script lang="ts" setup>
/**
 * The Give subpage (DEV-643, mockup frames 34-39). The form card keeps
 * the action honest: valid fields carry a mark and the "check out"
 * sentence, an invalid one carries its reason under the field, and the
 * disabled Give says in text what is missing. The irreversible fact sits
 * immediately above the action. Every runtime state stays on the same
 * screen: sending locks what is already typed (frame 36), a rejection
 * returns the form with the ruled headline and the reason under Details
 * (frame 38), and success replaces the form with a receipt carrying the
 * txid and the Explorer link (frame 37). An empty wallet offers Receive
 * instead of the form (frame 39). The send rides the same
 * `popup:sendLotus` message path the workspace Give uses, and the
 * friendly line comes from `friendlyNodeReason` with the raw reason kept
 * under Details (DEV-646).
 */
/** Vue components */
import { LCard, LInlineNotice, LLink } from '@lotusia/ui'
import SubpageShell from './SubpageShell.vue'
/** Vue APIs (explicit: this page renders under plain vitest too) */
import { computed, shallowRef, watchEffect } from 'vue'
/** Modules */
import { walletMessaging } from '@/entrypoints/background/messaging'
import { WalletTools } from '@/entrypoints/background/modules/wallet'
import { shortenAddress, toXpiFigure } from '@/entrypoints/popup/glance'
import {
  evaluateGiveAddress,
  evaluateGiveAmount,
  type FieldStatus,
} from '@/entrypoints/popup/give-form'
import { DEFAULT_EXPLORER_URL } from '@/utils/constants'
import { friendlyNodeReason } from '@/utils/error-codes'
import { isSha256, toSatoshiUnits } from '@/utils/functions'
/**
 * Vue properties
 */
const props = defineProps<{
  /** The wallet address the send comes from; only the display is shortened */
  address: string
  /** The spendable balance in satoshis */
  spendableBalance: string
}>()
/**
 * Vue emits
 */
const emit = defineEmits(['back', 'receive'])
/**
 * Vue refs
 */
/** The recipient address, as typed */
const outAddress = shallowRef('')
/** The amount, in XPI, as typed; overlong fractions truncate in place */
const outValue = shallowRef('')
/** The sent transaction id; null until a send lands */
const giveTxid = shallowRef<string | null>(null)
/** The raw reason a rejected send carries; empty when none */
const giveError = shallowRef('')
/** True while the send is on its way to the network */
const processing = shallowRef(false)
/** The Give amount field's validation status, written by the truncating effect */
const outValueStatus = shallowRef<FieldStatus>(undefined)
/**
 * Computed properties
 */
/** The wallet holds nothing spendable: the form swaps for the Receive offer */
const isEmptyWallet = computed(() => !(Number(props.spendableBalance) > 0))
/** The spendable balance as the grouped XPI figure the helper shows */
const spendableFigure = computed(() => toXpiFigure(props.spendableBalance))
/** The own address, shortened for the card head and the receipt's From row */
const displayAddress = computed(() => shortenAddress(props.address))
/** The recipient address field's validation, through the shared Give rules */
const outAddressStatus = computed<FieldStatus>(() =>
  evaluateGiveAddress(outAddress.value, candidate =>
    WalletTools.isValidAddress(candidate),
  ),
)
/** The Give amount field's validation, truncating overlong fractions in place */
watchEffect(() => {
  const { status, value } = evaluateGiveAmount(
    outValue.value,
    props.spendableBalance,
  )
  // write the (possibly truncated) amount back to the field
  if (value !== outValue.value) {
    outValue.value = value
  }
  outValueStatus.value = status
})
/** The Give action stands only on a valid form and no send in flight */
const canGive = computed(
  () =>
    outAddressStatus.value === 'success' &&
    outValueStatus.value === 'success' &&
    !processing.value,
)
/** What the disabled Give is missing, said in text next to the action */
const giveGateLine = computed(() => {
  const missing: string[] = []
  if (outAddressStatus.value !== 'success') {
    missing.push('a valid recipient address')
  }
  if (outValueStatus.value !== 'success') {
    missing.push('an amount within your spendable balance')
  }
  if (missing.length === 0) {
    return ''
  }
  return `Give unlocks with ${missing.join(' and ')}.`
})
/** Both fields validate: the ready sentence the frames draw under the action */
const fieldsCheckOut = computed(
  () => outAddressStatus.value === 'success' && outValueStatus.value === 'success',
)
/** A rejected send keeps the form and draws the notice under the card */
const rejected = computed(() => giveError.value !== '' && !processing.value)
/** The friendly line for the raw reason (DEV-646); the raw text stays too */
const friendlyGiveError = computed(() => friendlyNodeReason(giveError.value))
/**
 * Functions
 */
/**
 * Message the background `WalletManager` handler to send the `outValue`
 * amount of Lotus to the `outAddress` destination. The background answers
 * a txid on success and an error string otherwise; a thrown failure
 * carries its message as the raw reason. Both shapes state, through the
 * ruled headline, that nothing was sent.
 */
async function giveLotus(): Promise<void> {
  giveTxid.value = null
  giveError.value = ''
  processing.value = true
  try {
    const txidOrError = await walletMessaging.sendMessage('popup:sendLotus', {
      outAddress: outAddress.value,
      outValue: toSatoshiUnits(outValue.value),
    })
    if (!isSha256(txidOrError)) {
      giveError.value = txidOrError
    } else {
      giveTxid.value = txidOrError
    }
  } catch (e) {
    console.error('give: the send failed', e)
    giveError.value = e instanceof Error ? e.message : String(e)
  }
  processing.value = false
}
/** Clear a rejection so the form stands alone for a retry */
function clearGiveError(): void {
  giveError.value = ''
}
</script>
<!--
  Vue template
-->
<template>
  <SubpageShell title="Give" @back="emit('back')">
    <!-- frame 39: an empty wallet offers Receive instead of the form -->
    <LCard v-if="isEmptyWallet" as="section" data-testid="give-empty-card">
    <p class="mt-0 text-xs leading-[1.4] text-content-muted">
      <span data-numeric class="font-medium text-content">
        {{ spendableFigure }} XPI
      </span>
      spendable
    </p>
    <div class="grid gap-1 py-1.5">
      <p class="m-0 text-sm font-semibold text-content">No Lotus to give.</p>
      <p class="m-0 text-xs leading-[1.45] text-content-muted">
        Receive XPI to this wallet, then come back to send.
      </p>
    </div>
    <button
      type="button"
      data-testid="give-empty-receive"
      class="mt-3 inline-flex min-h-10 w-full items-center justify-center rounded-md bg-primary px-3 text-sm font-medium text-on-primary transition-colors hover:bg-primary-hover [@media(pointer:coarse)]:min-h-11"
      @click="emit('receive')"
    >
      Receive
    </button>
    <p class="mt-2 text-xs leading-[1.4] text-content-muted">
      Give is unavailable until the wallet holds Lotus.
    </p>
  </LCard>
  <!-- frames 34-38: the form card, the receipt, and the rejection -->
  <template v-else>
    <LCard
      as="section"
      data-testid="give-form-card"
      :aria-busy="processing ? 'true' : undefined"
    >
      <div class="mb-1.5 flex items-baseline justify-between gap-2.5">
        <h3 class="m-0 text-xs font-semibold text-content">From your wallet</h3>
        <span class="min-w-0 truncate font-mono text-xs text-content-subtle">
          {{ displayAddress }}
        </span>
      </div>
      <!-- frames 37: success replaces the form with the receipt -->
      <template v-if="giveTxid">
        <p
          class="m-0 font-mono text-xs font-medium uppercase leading-[1.3] tracking-[0.06em] text-success"
        >
          Sent
        </p>
        <p
          data-numeric
          data-testid="give-receipt-amount"
          class="mb-2 mt-0.5 whitespace-nowrap font-mono text-4xl font-medium leading-[1.05] tracking-[-0.03em]"
        >
          {{ outValue }}
          <span class="font-mono text-sm font-normal leading-none text-content-muted">XPI</span>
        </p>
        <dl class="m-0 grid" data-testid="give-receipt-rows">
          <div
            v-for="row in [
              { term: 'From', description: displayAddress },
              { term: 'To', description: shortenAddress(outAddress) },
              {
                term: 'Transaction',
                description: shortenAddress(giveTxid ?? '', 8, 8),
              },
              { term: 'Network', description: 'Mainnet' },
            ]"
            :key="row.term"
            class="flex items-baseline justify-between gap-2.5 border-t border-border py-[7px]"
          >
            <dt class="text-xs text-content-muted">{{ row.term }}</dt>
            <dd class="m-0 font-mono text-xs leading-[1.35]">
              {{ row.description }}
            </dd>
          </div>
        </dl>
        <LLink
          :href="`${DEFAULT_EXPLORER_URL}/tx/${giveTxid}`"
          external
          class="mt-2.5 inline-block"
          data-testid="give-explorer-link"
        >
          View on Explorer
        </LLink>
        <p class="mt-2.5 text-xs leading-[1.4] text-content-muted">
          The transaction is on chain and cannot be reversed.
        </p>
        <p
          data-testid="give-success-status"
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
          The network accepted it.
        </p>
      </template>
      <!-- frames 34-36, 38: the form -->
      <form v-else class="grid" @submit.prevent="giveLotus">
        <label class="block">
          <span class="mb-1 block text-xs font-medium text-content-muted">
            Recipient address
          </span>
          <span class="relative block">
            <input
              v-model="outAddress"
              type="text"
              spellcheck="false"
              data-testid="give-address"
              :disabled="processing"
              :aria-invalid="outAddressStatus === 'error' ? 'true' : undefined"
              class="h-8 w-full rounded-md border bg-surface-raised px-2 font-mono text-xs text-content outline-none disabled:border-border disabled:bg-surface-sunken disabled:text-content-muted"
              :class="outAddressStatus === 'success'
                ? 'border-success'
                : outAddressStatus === 'error'
                  ? 'border-danger'
                  : 'border-border-strong'"
            />
            <svg
              v-if="outAddressStatus === 'success'"
              class="pointer-events-none absolute right-[9px] top-1/2 size-[13px] -translate-y-1/2 text-success"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              aria-hidden="true"
            >
              <path d="M3 8.5l3 3 7-7" />
            </svg>
          </span>
          <span
            v-if="outAddressStatus === 'error'"
            data-testid="give-address-error"
            class="mt-1 block text-xs leading-[1.35] text-danger"
          >
            That is not a valid Lotus address.
          </span>
        </label>
        <label class="mt-3 block">
          <span class="mb-1 block text-xs font-medium text-content-muted">
            Amount
          </span>
          <span class="relative block">
            <input
              v-model="outValue"
              type="text"
              inputmode="decimal"
              data-numeric
              data-testid="give-amount"
              placeholder="0.000000"
              spellcheck="false"
              :disabled="processing"
              :aria-invalid="outValueStatus === 'error' ? 'true' : undefined"
              class="h-8 w-full rounded-md border bg-surface-raised px-2 pr-[38px] font-mono text-xs text-content outline-none disabled:border-border disabled:bg-surface-sunken disabled:text-content-muted"
              :class="outValueStatus === 'success'
                ? 'border-success'
                : outValueStatus === 'error'
                  ? 'border-danger'
                  : 'border-border-strong'"
            />
            <span
              class="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 font-mono text-xs leading-none text-content-subtle"
            >
              XPI
            </span>
          </span>
          <span
            v-if="outValueStatus === 'error'"
            data-testid="give-amount-error"
            class="mt-1 block text-xs leading-[1.35] text-danger"
          >
            Enter an amount above zero and within your spendable balance.
          </span>
        </label>
        <p class="mb-0 mt-1.5 text-xs leading-[1.4] text-content-muted">
          <span data-numeric class="font-medium text-content">
            {{ spendableFigure }} XPI
          </span>
          spendable
        </p>
        <p class="mb-0 mt-1.5 text-xs leading-[1.4] text-content-muted">
          Sending is final. There is no undo.
        </p>
        <button
          type="submit"
          data-testid="give-submit"
          :disabled="!canGive"
          class="mt-3 inline-flex min-h-10 w-full items-center justify-center rounded-md bg-primary px-3 text-sm font-medium text-on-primary transition-colors hover:bg-primary-hover disabled:pointer-events-none disabled:opacity-50 [@media(pointer:coarse)]:min-h-11"
        >
          {{ processing ? 'Sending' : 'Give' }}
        </button>
        <!-- frame 36: the sending line carries the busy state -->
        <p
          v-if="processing"
          data-testid="give-sending-status"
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
          Sending to the network. Fields are locked.
        </p>
        <!-- frame 34: the ready sentence under the action -->
        <p
          v-else-if="fieldsCheckOut"
          data-testid="give-ready-status"
          class="mb-0 mt-2 flex items-center gap-1.5 font-mono text-xs leading-[1.35] text-success"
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
          Address and amount check out.
        </p>
        <!-- the disabled Give explains in text what is missing -->
        <p
          v-else-if="giveGateLine"
          data-testid="give-gate-line"
          class="mb-0 mt-2 text-xs leading-[1.4] text-content-muted"
        >
          {{ giveGateLine }}
        </p>
        <div
          v-if="processing"
          class="mt-2 h-0.5 overflow-hidden rounded-[1px] bg-border"
          aria-hidden="true"
        >
          <i class="block h-full w-[38%] bg-content-subtle"></i>
        </div>
      </form>
    </LCard>
    <!-- frame 38: the rejection keeps the form and rules its own headline -->
    <LInlineNotice
      v-if="rejected"
      label="Send failed"
      eyebrow="Send failed"
      tone="danger"
      role="alert"
      data-testid="give-rejection-notice"
      claim="The network rejected this send. Nothing was sent."
      class="mt-2.5"
    >
      <template #cta>
        <div class="grid gap-1.5">
          <button
            type="button"
            data-testid="give-try-again"
            class="inline-flex min-h-[34px] items-center justify-center rounded-md border border-border-strong bg-surface-raised px-3 text-xs font-medium text-content transition-colors hover:border-content-muted [@media(pointer:coarse)]:min-h-11"
            @click="clearGiveError"
          >
            Try again
          </button>
          <details data-testid="give-rejection-details" open>
            <summary class="cursor-pointer text-xs text-content-muted">
              Details
            </summary>
            <p class="mb-1 mt-1 text-xs leading-[1.4] text-content-muted">
              {{ friendlyGiveError }}
            </p>
            <p class="m-0 font-mono text-xs leading-[1.35] text-content-muted">
              {{ giveError }}
            </p>
          </details>
        </div>
      </template>
    </LInlineNotice>
    </template>
  </SubpageShell>
</template>
<!--
  Vue style
-->
<style lang="css"></style>
