<script lang="ts" setup>
/**
 * The Receive subpage (DEV-643, mockup frames 32-33): one card doing
 * three jobs in reading order. The address row copies the full address,
 * the QR block is the extension's own composition inside the card frame
 * (the design model has no QR component; the same gap the panel's Wallet
 * page lists), and the optional request amount turns Copy request into an
 * ask. Each confirmation is a quiet polite line under the action that
 * caused it, so "Address copied" and "Request copied" share one
 * treatment. No public ranks, no sentiment.
 */
/** Vue components */
import { LCard } from '@lotusia/ui'
import QRCode from 'qrcode-vue3'
import SubpageShell from './SubpageShell.vue'
/** Vue APIs (explicit: this page renders under plain vitest too) */
import { computed, onBeforeUnmount, onMounted, shallowRef } from 'vue'
/** Modules */
import { shortenAddress } from '@/entrypoints/popup/glance'
/**
 * Vue properties
 */
const props = defineProps<{
  /** The full wallet address; only the display is shortened */
  address: string
}>()
/**
 * Vue emits
 */
const emit = defineEmits(['back'])
/**
 * Vue refs
 */
/** The optional request amount, in XPI, as typed */
const requestAmount = shallowRef('')
/** Which copy the visible confirmation belongs to; empty means none */
const copied = shallowRef<'' | 'address' | 'request'>('')
/** The QR's resolved inks, from the theme's tokens */
const qrInk = shallowRef('#000000')
const qrSurface = shallowRef('#ffffff')
/** The pending confirmation timer, cleared when a newer copy lands */
let copiedTimer: ReturnType<typeof setTimeout> | undefined
/**
 * Computed properties
 */
const displayAddress = computed(() => shortenAddress(props.address))
/** The request amount as a positive XPI figure, or empty when unusable */
const usableRequestAmount = computed(() => {
  const amount = Number(requestAmount.value)
  return requestAmount.value.trim().length > 0 &&
    Number.isFinite(amount) &&
    amount > 0
    ? amount.toLocaleString('en-US', { maximumFractionDigits: 6 })
    : ''
})
/** The QR's accessible label names the address it encodes */
const qrLabel = computed(() => `QR code for ${displayAddress.value}`)
/**
 * Vue lifecycle hooks
 */
/**
 * Resolve the QR's inks from the theme's content and surface tokens, so
 * the code follows the mode instead of pinning a palette. The popup has
 * no mode toggle; the scheme it opens with is the scheme it renders.
 */
onMounted(() => {
  const styles = getComputedStyle(document.documentElement)
  const content = styles.getPropertyValue('--content').trim()
  const surface = styles.getPropertyValue('--surface').trim()
  if (content) {
    qrInk.value = content
  }
  if (surface) {
    qrSurface.value = surface
  }
})
onBeforeUnmount(() => {
  if (copiedTimer !== undefined) {
    clearTimeout(copiedTimer)
  }
})
/**
 * Functions
 */
/**
 * Copy the bare address, or the request sentence when an amount stands
 * (the panel's Wallet page carries the same copy semantics). The
 * confirmation shows under the action that caused it and stands for two
 * seconds.
 * @param withAmount - True for the Copy request button, false for the bare address
 */
async function copyAddress(withAmount: boolean): Promise<void> {
  const text =
    withAmount && usableRequestAmount.value
      ? `Send ${usableRequestAmount.value} XPI to ${props.address}`
      : props.address
  try {
    await navigator.clipboard.writeText(text)
    if (copiedTimer !== undefined) {
      clearTimeout(copiedTimer)
    }
    copied.value = withAmount ? 'request' : 'address'
    copiedTimer = setTimeout(() => {
      copied.value = ''
    }, 2000)
  } catch (e) {
    console.error('failed to copy the receive request', e)
  }
}
</script>
<!--
  Vue template
-->
<template>
  <SubpageShell title="Receive" @back="emit('back')">
    <LCard as="section">
    <p
      class="font-mono text-xs font-medium uppercase leading-[1.3] tracking-[0.06em] text-content-subtle"
    >
      Your address
    </p>
    <div
      class="mt-[5px] flex items-center gap-1.5 rounded-md border border-border bg-surface py-1 pl-[9px] pr-[5px]"
    >
      <span class="min-w-0 truncate font-mono text-xs text-content">
        {{ displayAddress }}
      </span>
      <button
        type="button"
        class="ml-auto inline-flex size-[26px] flex-none items-center justify-center rounded-sm text-content-muted transition-colors hover:bg-surface-sunken hover:text-content"
        :aria-label="copied === 'address' ? 'Address copied' : 'Copy wallet address'"
        @click="copyAddress(false)"
      >
        <svg
          class="size-[13px]"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.4"
          aria-hidden="true"
        >
          <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
          <path
            d="M10.5 3.5v-1a1 1 0 0 0-1-1h-7a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h1"
          />
        </svg>
      </button>
    </div>
    <p
      v-if="copied === 'address'"
      data-testid="receive-address-copied"
      class="mt-1.5 flex items-center gap-1.5 font-mono text-xs leading-[1.35] text-success"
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
      Address copied
    </p>
    <div
      class="mt-2.5 grid place-items-center rounded-lg border border-border bg-surface p-3"
      data-testid="receive-qr-frame"
    >
      <Suspense>
        <QRCode
          :value="props.address"
          :width="132"
          :height="132"
          :margin="1"
          role="img"
          :aria-label="qrLabel"
          :qr-options="{ typeNumber: 0, mode: 'Byte', errorCorrectionLevel: 'M' }"
          :dots-options="{ type: 'square', color: qrInk }"
          :background-options="{ color: qrSurface }"
          :corners-square-options="{ type: 'square', color: qrInk }"
          :corners-dot-options="{ type: 'square', color: qrInk }"
        />
        <template #fallback>
          <span
            class="block size-[132px] rounded bg-surface-sunken"
            aria-hidden="true"
          ></span>
        </template>
      </Suspense>
    </div>
    <label class="mt-3 block">
      <span class="mb-1 block text-xs font-medium text-content-muted">
        Request amount (optional)
      </span>
      <span class="relative block">
        <input
          v-model="requestAmount"
          type="text"
          inputmode="decimal"
          data-numeric
          data-testid="receive-request-amount"
          placeholder="0.000000"
          spellcheck="false"
          class="h-8 w-full rounded-md border border-border-strong bg-surface-raised px-2 pr-[38px] font-mono text-xs text-content outline-none"
        />
        <span
          class="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 font-mono text-xs leading-none text-content-subtle"
        >
          XPI
        </span>
      </span>
    </label>
    <button
      type="button"
      data-testid="receive-copy-request"
      class="mt-2.5 inline-flex min-h-[34px] w-full items-center justify-center rounded-md border border-border-strong bg-surface-raised px-3 text-xs font-medium text-content transition-colors hover:border-content-muted [@media(pointer:coarse)]:min-h-11"
      @click="copyAddress(true)"
    >
      Copy request
    </button>
    <p
      v-if="copied === 'request'"
      data-testid="receive-request-copied"
      class="mt-2 flex items-center gap-1.5 font-mono text-xs leading-[1.35] text-success"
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
      Request copied
    </p>
    </LCard>
  </SubpageShell>
</template>
<!--
  Vue style
-->
<style lang="css"></style>
