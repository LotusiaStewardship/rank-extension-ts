<script lang="ts" setup>
/**
 * The onboarding create step (DEV-634, mockup frame 07): the generated
 * 12 words in a grid, the consequence named above the grid, the hide
 * toggle, and the checkbox as the gate. Continue stays disabled until the
 * sentence has been read, so no second dialog is needed. The words the
 * grid shows are the real generated phrase; the mockup's placeholder
 * fineprint does not apply.
 */
/** Vue components */
import { LInlineNotice } from '@lotusia/ui'
/**
 * Vue properties
 */
const props = defineProps<{
  /** The generated phrase, as words */
  words: string[]
  /** Whether the grid shows the words; hidden chips mask them */
  revealed: boolean
  /** Whether the user confirmed writing the words down */
  wroteDown: boolean
}>()
/**
 * Vue emits
 */
const emit = defineEmits([
  'toggle-reveal',
  'update:wroteDown',
  'back',
  'continue',
])
/**
 * Functions
 */
/** The zero-padded index chip, `01` through `12` */
function chipLabel(index: number): string {
  return String(index + 1).padStart(2, '0')
}
/** The checkbox change handler; the event target carries the new state */
function onWroteDown(event: Event): void {
  emit('update:wroteDown', (event.target as HTMLInputElement).checked)
}
</script>
<!--
  Vue template
-->
<template>
  <div class="flex grow flex-col gap-2">
    <h2 class="font-serif text-2xl font-medium leading-tight tracking-tight text-content">
      Write down these 12 words.
    </h2>
    <p class="text-base leading-normal text-content-muted">
      This phrase is the only way to recover the wallet. It never leaves this
      browser.
    </p>
    <div class="flex items-baseline justify-between gap-2.5">
      <span class="font-mono text-xs font-medium uppercase tracking-[0.06em] text-content-subtle">
        Recovery phrase
      </span>
      <button
        type="button"
        data-testid="onboarding-toggle-reveal"
        class="min-h-[22px] px-1 text-xs font-medium text-content-muted transition-colors hover:text-content"
        @click="emit('toggle-reveal')"
      >
        {{ props.revealed ? 'Hide words' : 'Show words' }}
      </button>
    </div>
    <section class="rounded-lg border border-border bg-surface-raised p-2.5">
      <div class="grid grid-cols-3 gap-[5px]">
        <span
          v-for="(word, index) in props.words"
          :key="index"
          data-testid="onboarding-seed-chip"
          class="flex items-baseline gap-[5px] rounded-sm border border-border bg-surface px-[7px] py-1 font-mono text-xs leading-tight text-content"
        >
          <em class="not-italic text-content-subtle">{{ chipLabel(index) }}</em>
          {{ props.revealed ? word : '·····' }}
        </span>
      </div>
    </section>
    <LInlineNotice
      label="Phrase warning"
      eyebrow="Warning"
      tone="warning"
      claim="Anyone with these words can spend your Lotus."
    />
    <label class="flex items-center gap-2 text-xs text-content">
      <input
        type="checkbox"
        data-testid="onboarding-wrote-down"
        class="size-3.5 accent-content"
        :checked="props.wroteDown"
        @change="onWroteDown"
      />
      I wrote them down
    </label>
    <div class="mt-auto flex gap-2 border-t border-border pb-3 pt-2.5">
      <button
        type="button"
        class="inline-flex min-h-10 flex-1 items-center justify-center rounded-md border border-border-strong bg-surface-raised px-3 text-base font-medium text-content transition-colors hover:border-content-muted"
        @click="emit('back')"
      >
        Back
      </button>
      <button
        type="button"
        data-testid="onboarding-seed-continue"
        :disabled="!props.wroteDown"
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
