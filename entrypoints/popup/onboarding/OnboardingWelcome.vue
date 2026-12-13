<script lang="ts" setup>
/**
 * The onboarding welcome step (DEV-634, mockup frame 06): the one-line
 * promise, the two paths as choice rows, and the footer price line. One
 * decision per screen; the choice is the screen.
 */
/**
 * Vue emits
 */
const emit = defineEmits(['create', 'import'])
</script>
<!--
  Vue template
-->
<template>
  <div class="flex grow flex-col gap-2">
    <h2 class="font-serif text-3xl font-medium leading-[1.08] tracking-tight text-content">
      A reputation layer for X.
    </h2>
    <p class="text-base leading-normal text-content-muted">
      Your keys stay in this browser. Nothing leaves the extension.
    </p>
    <div class="mt-2 grid gap-2.5">
      <button
        type="button"
        data-testid="onboarding-create"
        class="grid gap-[3px] rounded-lg border border-border bg-surface-raised px-3 py-[11px] text-left transition-colors hover:border-border-strong"
        @click="emit('create')"
      >
        <span
          class="flex items-center justify-between gap-2.5 text-base font-semibold text-content"
        >
          Create a new wallet
          <span class="text-content-subtle">&rarr;</span>
        </span>
        <span class="text-xs leading-snug text-content-muted">
          Start fresh. You will get 12 words to write down.
        </span>
      </button>
      <button
        type="button"
        data-testid="onboarding-import"
        class="grid gap-[3px] rounded-lg border border-border bg-surface-raised px-3 py-[11px] text-left transition-colors hover:border-border-strong"
        @click="emit('import')"
      >
        <span
          class="flex items-center justify-between gap-2.5 text-base font-semibold text-content"
        >
          Import an existing wallet
          <span class="text-content-subtle">&rarr;</span>
        </span>
        <span class="text-xs leading-snug text-content-muted">
          Bring in a phrase you already use.
        </span>
      </button>
    </div>
    <div class="mt-auto border-t border-border pb-3 pt-2.5">
      <p
        class="flex items-baseline justify-between gap-2.5 font-mono text-xs text-content-muted"
      >
        <span data-numeric>100 XPI per vote</span>
      </p>
    </div>
  </div>
</template>
<!--
  Vue style
-->
<style lang="css"></style>
