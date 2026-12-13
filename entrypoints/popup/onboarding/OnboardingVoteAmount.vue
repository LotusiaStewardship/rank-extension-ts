<script lang="ts" setup>
/**
 * The onboarding vote amount step (DEV-634, mockup frame 11): the
 * presets, the custom amount with its XPI unit, and the burn policy line.
 * Every Endorse and Flag burns the same amount either direction. The
 * parent owns the value and the write.
 */
/** Modules */
import { VOTE_AMOUNT_PRESETS } from './state'
/**
 * Vue properties
 */
const props = defineProps<{
  /** The amount as typed or preset */
  amount: string
  /** Whether the amount can be stored; the action stays disabled otherwise */
  valid: boolean
}>()
/**
 * Vue emits
 */
const emit = defineEmits(['update:amount', 'back', 'continue'])
/**
 * Functions
 */
/** The preset click handler */
function pickPreset(preset: string): void {
  emit('update:amount', preset)
}
/** The custom input handler; the parent owns validation */
function onAmountInput(event: Event): void {
  emit('update:amount', (event.target as HTMLInputElement).value)
}
</script>
<!--
  Vue template
-->
<template>
  <div class="flex grow flex-col gap-2">
    <h2 class="font-serif text-2xl font-medium leading-tight tracking-tight text-content">
      Set your vote amount.
    </h2>
    <p class="text-base leading-normal text-content-muted">
      Every Endorse and Flag burns this amount.
    </p>
    <p class="mb-0.5 mt-2.5 flex items-baseline gap-1.5 whitespace-nowrap">
      <span
        data-testid="onboarding-vote-figure"
        data-numeric
        class="font-mono text-4xl font-medium leading-[1.05] tracking-[-0.03em] text-content"
      >
        {{ props.amount }}
      </span>
      <span class="font-mono text-base leading-none text-content-muted">XPI</span>
    </p>
    <div class="grid grid-cols-3 gap-1.5">
      <button
        v-for="preset in VOTE_AMOUNT_PRESETS"
        :key="preset"
        type="button"
        :data-testid="`onboarding-vote-preset-${preset}`"
        :aria-pressed="props.amount === preset ? 'true' : 'false'"
        class="h-8 rounded-md border font-mono text-xs text-content transition-colors"
        :class="props.amount === preset
          ? 'border-content bg-content text-surface'
          : 'border-border-strong bg-surface-raised hover:border-content-muted'"
        @click="pickPreset(preset)"
      >
        {{ preset }}
      </button>
    </div>
    <label class="mt-0.5 block">
      <span class="mb-1 block text-xs font-medium text-content-muted">
        Custom amount
      </span>
      <span class="relative block">
        <input
          :value="props.amount"
          type="text"
          data-testid="onboarding-vote-input"
          data-numeric
          inputmode="decimal"
          autocomplete="off"
          spellcheck="false"
          class="h-8 w-full rounded-md border border-border-strong bg-surface-raised pr-[38px] pl-2 font-mono text-xs text-content outline-none"
          @input="onAmountInput"
        />
        <span
          class="absolute right-2 top-1/2 -translate-y-1/2 font-mono text-xs text-content-subtle"
        >
          XPI
        </span>
      </span>
    </label>
    <p class="text-xs leading-snug text-content-muted">
      This amount burns with every Endorse or Flag.
    </p>
    <p
      class="mt-auto border-t border-border pt-2 text-xs leading-normal text-content-muted"
    >
      Voting burns Lotus: the same amount either direction.
    </p>
    <div class="flex gap-2 border-t border-border pb-3 pt-2.5">
      <button
        type="button"
        class="inline-flex min-h-10 flex-1 items-center justify-center rounded-md border border-border-strong bg-surface-raised px-3 text-base font-medium text-content transition-colors hover:border-content-muted"
        @click="emit('back')"
      >
        Back
      </button>
      <button
        type="button"
        data-testid="onboarding-vote-continue"
        :disabled="!props.valid"
        class="inline-flex min-h-10 flex-1 items-center justify-center rounded-md bg-primary px-3 text-base font-medium text-on-primary transition-colors hover:bg-primary-hover disabled:pointer-events-none disabled:bg-border disabled:text-content-subtle"
        @click="emit('continue')"
      >
        Continue
      </button>
    </div>
  </div>
</template>
<!--
  Vue style
-->
<style lang="css"></style>
