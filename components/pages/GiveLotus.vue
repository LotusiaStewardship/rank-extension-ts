<script setup lang="ts">
/** Vue components */
import { LPageHeader } from '@lotusia/ui'
import LoadingSpinnerMessage from '@/components/LoadingSpinnerMessage.vue'
import GiveLotusResult from '@/components/pages/give/GiveLotusResult.vue'
import GiveLotusEmptyWallet from '@/components/pages/give/GiveLotusEmptyWallet.vue'
/** Modules and type imports */
import { walletMessaging } from '@/entrypoints/background/messaging'
import { WalletTools } from '@/entrypoints/background/modules/wallet'
import {
  evaluateGiveAddress,
  evaluateGiveAmount,
  type FieldStatus,
} from '@/entrypoints/popup/give-form'
/**
 * Vue definitions
 */
const props = defineProps<{
  spendableBalance: string
}>()
/**
 * Constants
 */
const { isValidAddress } = WalletTools
const { sendMessage } = walletMessaging
const outAddress = shallowRef('')
const outValue = shallowRef('')
const giveTxid = shallowRef<string | null>(null)
const giveError = shallowRef<string | null>(null)
const processing = shallowRef(false)
/**
 * Vue computed properties
 */
const spendableBalanceXPI = computed(() => toLotusUnits(props.spendableBalance).toString().split('.')[0])
const spendableBalanceDecimal = computed(() => toLotusUnits(props.spendableBalance).toString().split('.')[1])
const isInputDataValid = computed(() => outValueValidationStatus.value === 'success' && outAddressValidationStatus.value === 'success')
/** Input field validation enforcing a Lotus address through bitcore-lib */
const outAddressValidationStatus = computed(() =>
  evaluateGiveAddress(outAddress.value, isValidAddress),
)
/** Input field validation enforcing balance and decimal units; an overlong fraction is truncated in place */
const outValueValidationStatus = ref<FieldStatus>(undefined)
watchEffect(() => {
  const { status, value } = evaluateGiveAmount(outValue.value, props.spendableBalance)
  // write the (possibly truncated) amount back to the field
  if (value !== outValue.value) {
    outValue.value = value
  }
  outValueValidationStatus.value = status
})
/**
 * Functions
 */
/** Clear state for previous give operation */
function resetGiveLotusResult() {
  giveTxid.value = null
  giveError.value = null
}
/** Reset entire form */
function resetForm() {
  outAddress.value = ''
  outValue.value = ''
  processing.value = false
}
/**
 * Message the background `WalletManager` handler to send the `outValue` amount of Lotus
 * to the `outAddress` destination
 */
async function giveLotus() {
  resetGiveLotusResult()
  processing.value = true
  const txidOrError = await sendMessage('popup:sendLotus', {
    outAddress: outAddress.value,
    outValue: toSatoshiUnits(outValue.value),
  })
  // processing is done, but keep form data if there was an error
  if (!isSha256(txidOrError)) {
    giveError.value = txidOrError
    processing.value = false
    return
  }
  giveTxid.value = txidOrError
  resetForm()
}
</script>

<template>
  <div class="py-2 px-6">
    <LPageHeader>
      <template #title>
        <h4>Give Lotus</h4>
      </template>
    </LPageHeader>
    <GiveLotusEmptyWallet v-if="spendableBalance === '0'" />
    <template v-else>
      <!-- Friend's Lotus address -->
      <div class="py-2 flex">
        <div class="flex-grow">
          <label for="give-address" class="block text-sm font-medium text-content">Friend's Lotus address</label>
          <input id="give-address" v-model="outAddress" type="text" :disabled="processing"
            class="mt-1 w-full rounded-lg border bg-surface px-3 py-1.5 text-sm text-content disabled:opacity-50"
            :class="outAddressValidationStatus === 'success'
              ? 'border-success'
              : outAddressValidationStatus === 'error'
                ? 'border-danger'
                : 'border-border-strong'" />
          <p class="mt-1 text-xs text-content-muted">
            Copy and paste your friend's Lotus address here
          </p>
        </div>
      </div>
      <!-- Amount of Lotus to Give -->
      <div class="py-2 flex">
        <div class="flex-grow">
          <label for="give-amount" class="block text-sm font-medium text-content">Amount of Lotus to Give</label>
          <input id="give-amount" v-model="outValue" type="number" :disabled="processing" min="0" step="0.000001"
            class="mt-1 w-full rounded-lg border bg-surface px-3 py-1.5 text-sm text-content disabled:opacity-50"
            :class="outValueValidationStatus === 'success'
              ? 'border-success'
              : outValueValidationStatus === 'error'
                ? 'border-danger'
                : 'border-border-strong'" />
        </div>
      </div>
      <!-- Give Now button and spendable balance -->
      <div class="py-2 flex justify-between items-center">
        <div>
          <button type="button" :disabled="!isInputDataValid || processing" @click="giveLotus"
            class="rounded-lg border border-border-strong px-3 py-1.5 text-sm font-medium text-primary-text transition-colors hover:bg-surface-sunken disabled:pointer-events-none disabled:opacity-50">
            Give Now</button>
        </div>
        <div class="text-primary-text">
          <span class="text-sm">
            {{ spendableBalanceXPI }}.<span class="text-xs">{{ spendableBalanceDecimal }}
            </span>
            XPI spendable
          </span>
        </div>
      </div>
      <!-- Loading spinner and result -->
      <LoadingSpinnerMessage v-show="processing" message="Processing..." />
      <GiveLotusResult :txid="giveTxid" :error="giveError" @reset="resetGiveLotusResult" />
    </template>
  </div>
</template>
