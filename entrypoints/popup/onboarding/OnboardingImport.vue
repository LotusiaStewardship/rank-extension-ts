<script lang="ts" setup>
/**
 * The onboarding import step (DEV-634, mockup frame 08): the pasted
 * phrase, the reason it is rejected while it is wrong, and the import
 * action that stays disabled until the phrase validates. Words are
 * checked before anything is stored.
 */
/**
 * Vue properties
 */
const props = defineProps<{
  /** The phrase as pasted */
  phrase: string
  /** The field's status: untouched, rejected with a reason, or acceptable */
  status: 'idle' | 'error' | 'ready'
  /** The rejection reason, present while the status is error */
  error?: string
}>()
/**
 * Vue emits
 */
const emit = defineEmits(['update:phrase', 'back', 'import'])
/**
 * Functions
 */
/** The textarea input handler; the parent owns the evaluation */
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
      Paste the 12 words you already use.
    </p>
    <label class="mt-1.5 block">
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
    <p
      v-if="props.status === 'error'"
      id="onboarding-import-error"
      data-testid="onboarding-import-error"
      class="text-xs leading-snug text-danger"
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
