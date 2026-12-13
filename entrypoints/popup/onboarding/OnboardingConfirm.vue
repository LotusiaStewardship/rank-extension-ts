<script lang="ts" setup>
/**
 * The onboarding confirm step (DEV-634, mockup frame 09): three word
 * positions typed back from the copy the user wrote down. There is no
 * Back here; showing the phrase again would undo the proof. The parent
 * owns the answers and the gate; this step renders the fields and the
 * per-field verdicts.
 */
import { computed } from 'vue'
/** Modules */
import {
  confirmErrorLine,
  confirmTitle,
  evaluateConfirmInput,
  seedWords,
} from './state'
/**
 * Vue properties
 */
const props = defineProps<{
  /** The phrase the flow generated */
  phrase: string
  /** The 1-based word positions being asked, ascending */
  positions: number[]
  /** The typed answers, in the positions' order */
  answers: string[]
}>()
/**
 * Vue emits
 */
const emit = defineEmits(['answer', 'continue'])
/**
 * View computed properties
 */
/** Per-field verdicts: untouched while empty, then a verdict */
const verdicts = computed(() =>
  props.positions.map((position, index) => {
    const words = seedWords(props.phrase)
    return evaluateConfirmInput(position, words[position - 1] ?? '', props.answers[index] ?? '')
  }),
)
/**
 * Functions
 */
/** The input handler; the parent stores the answer and owns the gate */
function onAnswer(index: number, event: Event): void {
  emit('answer', index, (event.target as HTMLInputElement).value)
}
</script>
<!--
  Vue template
-->
<template>
  <div class="flex grow flex-col gap-2">
    <h2 class="font-serif text-2xl font-medium leading-tight tracking-tight text-content">
      {{ confirmTitle(props.positions) }}
    </h2>
    <p class="text-base leading-normal text-content-muted">
      Type them from the copy you wrote down.
    </p>
    <label
      v-for="(position, index) in props.positions"
      :key="position"
      class="mt-0.5 block"
    >
      <span class="mb-1 block text-xs font-medium text-content-muted">
        Word {{ position }}
      </span>
      <input
        :value="props.answers[index] ?? ''"
        type="text"
        :data-testid="`onboarding-confirm-input-${index}`"
        autocomplete="off"
        spellcheck="false"
        class="h-8 w-full rounded-md border border-border-strong bg-surface-raised px-2 font-mono text-xs text-content outline-none"
        :class="verdicts[index] === 'error' ? 'border-danger' : ''"
        :aria-invalid="verdicts[index] === 'error' ? 'true' : undefined"
        :aria-describedby="verdicts[index] === 'error' ? `onboarding-confirm-error-${position}` : undefined"
        @input="onAnswer(index, $event)"
      />
      <span
        v-if="verdicts[index] === 'error'"
        :id="`onboarding-confirm-error-${position}`"
        class="mt-1 block text-xs leading-snug text-danger"
      >
        {{ confirmErrorLine(position) }}
      </span>
    </label>
    <p class="mt-auto font-mono text-xs leading-normal text-content-subtle">
      There is no Back here: it would show the phrase again.
    </p>
    <div class="flex gap-2 border-t border-border pb-3 pt-2.5">
      <button
        type="button"
        data-testid="onboarding-confirm-continue"
        :disabled="!verdicts.every(verdict => verdict === 'ok')"
        class="inline-flex min-h-10 w-full flex-1 items-center justify-center rounded-md bg-primary px-3 text-base font-medium text-on-primary transition-colors hover:bg-primary-hover disabled:pointer-events-none disabled:bg-border disabled:text-content-subtle"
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
