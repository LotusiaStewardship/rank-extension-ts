<script lang="ts" setup>
/**
 * The glance wallet card (DEV-632, DEV-652). The balance is the only
 * figure at display size and it is set in the mono face at the mockup's
 * figure treatment (weight 500, 1.05 leading, -0.03em tracking); the
 * address row carries a copy affordance that always copies the full
 * address and confirms it with the same visible polite status line the
 * Wallet page uses, beside the button's own label swap; and the Receive
 * and Give buttons stay secondary so no viewport ever holds two solid
 * buttons for the same job. An empty wallet drops the buttons: the
 * footer offers Receive and Give instead.
 */
/** Vue components */
import { LCard } from '@lotusia/ui'
/** Vue */
import { computed, shallowRef } from 'vue'
/** Modules */
import { shortenAddress, toXpiFigure } from '@/entrypoints/popup/glance'
/**
 * Vue properties
 */
const props = defineProps<{
  /** The full wallet address; only the display is shortened */
  address: string
  /** The total balance in satoshis */
  totalBalance: string
  /** The wallet holds no Lotus, so the card drops its Receive and Give buttons */
  empty: boolean
}>()
/**
 * Vue emits
 */
const emit = defineEmits(['receive', 'give'])
/**
 * Vue refs
 */
/** Transient copy confirmation on the address affordance */
const copied = shallowRef(false)
/**
 * Computed properties
 */
const displayAddress = computed(() => shortenAddress(props.address))
/**
 * Functions
 */
/** A failed copy must not surface as an unhandled rejection in the popup */
async function copyAddress(): Promise<void> {
  try {
    await navigator.clipboard.writeText(props.address)
    copied.value = true
    setTimeout(() => {
      copied.value = false
    }, 2000)
  } catch (e) {
    console.error('failed to copy the wallet address', e)
  }
}
</script>
<!--
  Vue template
-->
<template>
  <LCard as="section">
    <p class="font-mono text-xs font-medium uppercase tracking-[0.06em] text-content-subtle">
      Your wallet
    </p>
    <p class="mt-[5px] flex items-baseline gap-1.5 whitespace-nowrap">
      <span
        data-numeric
        class="font-mono text-4xl font-medium leading-[1.05] tracking-[-0.03em] tabular-nums"
      >
        {{ toXpiFigure(props.totalBalance) }}
      </span>
      <span class="font-mono text-sm leading-none text-content-muted">XPI</span>
    </p>
    <div class="mt-[7px] flex items-center gap-1">
      <span class="truncate font-mono text-xs text-content-muted">
        {{ displayAddress }}
      </span>
      <button
        type="button"
        class="inline-flex size-[26px] flex-none items-center justify-center rounded-sm text-content-muted transition-colors hover:bg-surface-sunken hover:text-content"
        :aria-label="copied ? 'Address copied' : 'Copy wallet address'"
        @click="copyAddress"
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
      v-if="copied"
      data-testid="glance-address-copied"
      class="mt-1 text-xs text-success"
      role="status"
      aria-live="polite"
    >
      Address copied.
    </p>
    <div v-if="!props.empty" class="mt-[9px] grid grid-cols-2 gap-2">
      <button
        type="button"
        class="inline-flex min-h-[34px] items-center justify-center rounded-md border border-border-strong bg-surface-raised px-3 text-xs font-medium text-content transition-colors hover:border-content-muted"
        @click="emit('receive')"
      >
        Receive
      </button>
      <button
        type="button"
        class="inline-flex min-h-[34px] items-center justify-center rounded-md border border-border-strong bg-surface-raised px-3 text-xs font-medium text-content transition-colors hover:border-content-muted"
        @click="emit('give')"
      >
        Give
      </button>
    </div>
  </LCard>
</template>
<!--
  Vue style
-->
<style lang="css"></style>
