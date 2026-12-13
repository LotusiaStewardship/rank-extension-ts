<script lang="ts" setup>
/**
 * The onboarding import step (DEV-634, mockup frame 08; DEV-647): twelve
 * individual word fields in the frame's chrome, each word checked against
 * the BIP39 English wordlist as it is entered. A wrong word marks its
 * field and stays; a correct word hands focus to the next field. The
 * fields assemble into the phrase the parent evaluates with the one rule
 * in `state.ts`, so the mnemonic check is written once. A quiet paste
 * path stays beside the grid for 15, 18, 21, and 24 word phrases, so a
 * v1 import is never lost. The pattern is lotus-web-wallet's restore
 * modal, on the extension's own markup.
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue'
/** Modules */
import {
  IMPORT_WORD_SLOTS,
  evaluateImportWord,
  normalizeSeedWord,
  phraseFromImportWords,
  type ImportWordVerdict,
} from './state'
/**
 * Vue properties
 */
const props = defineProps<{
  /** The phrase as assembled or pasted, for the paste field */
  phrase: string
  /** The phrase's status: untouched, rejected with a reason, or acceptable */
  status: 'idle' | 'error' | 'ready'
  /** The rejection reason, present while the status is error */
  error?: string
}>()
/**
 * Vue emits
 */
const emit = defineEmits(['update:phrase', 'back', 'import'])
/**
 * Vue state
 */
/** Which surface is open: the twelve fields, or the paste field */
const mode = ref<'words' | 'paste'>('words')
/** The twelve fields' contents, in order */
const words = ref<string[]>(
  Array.from({ length: IMPORT_WORD_SLOTS }, () => ''),
)
/** The field elements, for the focus the verdicts hand over */
const wordRefs: (HTMLInputElement | null)[] = Array.from(
  { length: IMPORT_WORD_SLOTS },
  () => null,
)
/**
 * View computed properties
 */
/** Per-field verdicts: untouched while empty, then a verdict */
const verdicts = computed<ImportWordVerdict[]>(() =>
  words.value.map(word => evaluateImportWord(word)),
)
/** How many fields carry a word */
const filledCount = computed(
  () =>
    words.value.filter(word => normalizeSeedWord(word).length > 0).length,
)
/** The fields assembled into the phrase the parent evaluates */
const assembled = computed(() => phraseFromImportWords(words.value))
/**
 * The phrase-level line shows while the paste path is open or the grid
 * is full: a half-typed grid does not shout the count message, the quiet
 * counter carries it instead
 */
const showPhraseError = computed(
  () =>
    props.status === 'error' &&
    (mode.value === 'paste' || filledCount.value === IMPORT_WORD_SLOTS),
)
/**
 * Functions
 */
/** Record one field element for the focus handovers */
function setWordRef(index: number, el: unknown): void {
  wordRefs[index] = (el as HTMLInputElement | null) ?? null
}
/** The fields' phrase flows to the parent, which owns the evaluation */
watch(assembled, phrase => emit('update:phrase', phrase))
/** The first field takes focus when the step opens */
onMounted(() => {
  if (mode.value === 'words') {
    wordRefs[0]?.focus()
  }
})
/**
 * One field's input: normalize, mark, and hand focus over only when the
 * word is real. A wrong word keeps the focus where it is.
 */
function onWordInput(index: number, event: Event): void {
  const input = event.target as HTMLInputElement
  const value = normalizeSeedWord(input.value)
  input.value = value
  words.value[index] = value
  if (evaluateImportWord(value) === 'ok' && index < IMPORT_WORD_SLOTS - 1) {
    void nextTick(() => wordRefs[index + 1]?.focus())
  }
}
/**
 * Field navigation: Backspace on an empty field steps back, the arrows
 * step along the row the caret is at the edge of
 */
function onWordKeydown(index: number, event: KeyboardEvent): void {
  const input = event.target as HTMLInputElement
  if (event.key === 'Backspace' && input.value.length === 0 && index > 0) {
    event.preventDefault()
    wordRefs[index - 1]?.focus()
    return
  }
  if (event.key === 'ArrowLeft' && index > 0 && input.selectionStart === 0) {
    event.preventDefault()
    wordRefs[index - 1]?.focus()
    return
  }
  if (
    event.key === 'ArrowRight' &&
    index < IMPORT_WORD_SLOTS - 1 &&
    input.selectionStart === input.value.length
  ) {
    event.preventDefault()
    wordRefs[index + 1]?.focus()
  }
}
/**
 * A multi-word paste into a field fills the fields from there, the way a
 * copied phrase arrives; a single word falls through to the input round
 */
function onWordPaste(index: number, event: ClipboardEvent): void {
  const text = event.clipboardData?.getData('text') ?? ''
  const pieces = text.trim().split(/\s+/).filter(piece => piece.length > 0)
  if (pieces.length <= 1) {
    return
  }
  event.preventDefault()
  const next = [...words.value]
  let cursor = index
  for (const piece of pieces) {
    if (cursor >= IMPORT_WORD_SLOTS) {
      break
    }
    next[cursor] = normalizeSeedWord(piece)
    cursor += 1
  }
  words.value = next
  const target = Math.min(cursor, IMPORT_WORD_SLOTS - 1)
  void nextTick(() => wordRefs[target]?.focus())
}
/** The paste field's input handler; the parent owns the evaluation */
function onPhraseInput(event: Event): void {
  emit('update:phrase', (event.target as HTMLInputElement).value)
}
</script>
<!--
  Vue template
-->
<template>
  <div class="flex grow flex-col gap-2">
    <h2 class="font-serif text-2xl font-medium leading-tight tracking-tight text-content">
      Import an existing wallet.
    </h2>
    <p class="text-base leading-normal text-content-muted">
      Type the 12 words you already use.
    </p>
    <div v-if="mode === 'words'" class="mt-1 grid grid-cols-3 gap-1.5">
      <div
        v-for="(_, index) in IMPORT_WORD_SLOTS"
        :key="index"
        class="relative"
      >
        <span
          aria-hidden="true"
          class="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 font-mono text-[10px] leading-none text-content-subtle"
        >
          {{ index + 1 }}
        </span>
        <input
          :ref="el => setWordRef(index, el)"
          :value="words[index] ?? ''"
          type="text"
          :data-testid="`onboarding-import-word-${index}`"
          :aria-label="`Word ${index + 1}`"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          placeholder="word"
          class="h-9 w-full rounded-md border border-border-strong bg-surface-raised pl-6 pr-1.5 font-mono text-xs text-content outline-none"
          :class="verdicts[index] === 'error' ? 'border-danger' : ''"
          :aria-invalid="verdicts[index] === 'error' ? 'true' : undefined"
          @input="onWordInput(index, $event)"
          @keydown="onWordKeydown(index, $event)"
          @paste="onWordPaste(index, $event)"
        />
      </div>
    </div>
    <div
      v-if="mode === 'words'"
      class="flex items-center justify-between gap-2"
    >
      <p
        data-testid="onboarding-import-word-count"
        class="m-0 text-xs leading-snug text-content-muted"
      >
        {{ filledCount }} of 12 words.
      </p>
      <button
        type="button"
        data-testid="onboarding-import-switch-paste"
        class="border-0 bg-transparent p-0 font-mono text-xs leading-snug text-content-subtle underline decoration-border-strong underline-offset-2 transition-colors hover:text-content-muted"
        @click="mode = 'paste'"
      >
        Paste a 15, 18, 21, or 24 word phrase
      </button>
    </div>
    <label v-else class="mt-1.5 block">
      <span class="mb-1 block text-xs font-medium text-content-muted">
        Recovery phrase
      </span>
      <textarea
        :value="props.phrase"
        rows="5"
        data-testid="onboarding-import-phrase"
        autocomplete="off"
        spellcheck="false"
        class="w-full resize-none rounded-md border border-border-strong bg-surface-raised px-2 py-[7px] font-mono text-xs leading-normal text-content outline-none"
        :class="props.status === 'error' ? 'border-danger' : ''"
        :aria-invalid="props.status === 'error' ? 'true' : undefined"
        :aria-describedby="props.status === 'error' ? 'onboarding-import-error' : undefined"
        @input="onPhraseInput"
      ></textarea>
    </label>
    <button
      v-if="mode === 'paste'"
      type="button"
      data-testid="onboarding-import-switch-words"
      class="self-start border-0 bg-transparent p-0 font-mono text-xs leading-snug text-content-subtle underline decoration-border-strong underline-offset-2 transition-colors hover:text-content-muted"
      @click="mode = 'words'"
    >
      Type the 12 words instead
    </button>
    <p
      v-if="showPhraseError"
      id="onboarding-import-error"
      data-testid="onboarding-import-error"
      class="m-0 text-xs leading-snug text-danger"
    >
      {{ props.error }}
    </p>
    <p class="text-xs leading-snug text-content-muted">
      Words are checked before anything is stored.
    </p>
    <p class="mt-auto font-mono text-xs leading-normal text-content-subtle">
      The phrase stays in this browser. No server sees it.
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
        data-testid="onboarding-import-submit"
        :disabled="props.status !== 'ready'"
        class="inline-flex min-h-10 flex-1 items-center justify-center rounded-md bg-primary px-3 text-base font-medium text-on-primary transition-colors hover:bg-primary-hover disabled:pointer-events-none disabled:bg-border disabled:text-content-subtle"
        @click="emit('import')"
      >
        Import wallet
      </button>
    </div>
  </div>
</template>
<!--
  Vue style
-->
<style lang="css"></style>
