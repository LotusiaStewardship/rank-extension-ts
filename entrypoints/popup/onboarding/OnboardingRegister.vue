<script lang="ts" setup>
/**
 * The onboarding register step (DEV-634, mockup frame 10): the three
 * confirmed program benefits, the note that says voting works either way,
 * and Register and Not now as peers. Declining is a decision, not a
 * dismissal. The copy names no cadence: the repo copy confirms the news
 * bulletin, the engagement rewards, and the onboarding fund, nothing
 * monthly.
 */
/**
 * Vue properties
 */
const props = defineProps<{
  /** Whether the registration round is in flight */
  registering: boolean
  /** The quiet failure line, empty while none */
  error: string
}>()
/**
 * Vue emits
 */
const emit = defineEmits(['register', 'skip'])
/**
 * Constants
 */
/** The confirmed program terms, in the order the mockup shows them */
const benefits = [
  {
    title: 'News bulletin',
    claim: 'Updates from the Lotusia Stewardship.',
  },
  {
    title: 'Engagement rewards',
    claim: 'XPI for taking part.',
  },
  {
    title: 'Onboarding fund',
    claim: 'A small grant for your first votes.',
  },
] as const
</script>
<!--
  Vue template
-->
<template>
  <div class="flex grow flex-col gap-2">
    <h2 class="font-serif text-2xl font-medium leading-tight tracking-tight text-content">
      Stewardship registration.
    </h2>
    <p class="text-base leading-normal text-content-muted">
      Registration signs your instance id. It never exposes your keys.
    </p>
    <section class="rounded-lg border border-border bg-surface-raised px-3 py-2.5">
      <ul class="grid list-none gap-2 p-0">
        <li
          v-for="benefit in benefits"
          :key="benefit.title"
          class="text-xs leading-snug text-content-muted"
        >
          <b class="mb-0.5 block text-xs font-semibold text-content">
            {{ benefit.title }}
          </b>
          {{ benefit.claim }}
        </li>
      </ul>
    </section>
    <p
      v-if="props.error"
      data-testid="onboarding-register-error"
      class="text-xs leading-snug text-danger"
    >
      {{ props.error }}
    </p>
    <p class="text-xs leading-snug text-content-muted">
      Registration is not a gate. Voting works either way.
    </p>
    <div class="mt-auto flex gap-2 border-t border-border pb-3 pt-2.5">
      <button
        type="button"
        data-testid="onboarding-register-skip"
        :disabled="props.registering"
        class="inline-flex min-h-10 flex-1 items-center justify-center rounded-md border border-border-strong bg-surface-raised px-3 text-base font-medium text-content transition-colors hover:border-content-muted disabled:pointer-events-none disabled:opacity-50"
        @click="emit('skip')"
      >
        Not now
      </button>
      <button
        type="button"
        data-testid="onboarding-register-submit"
        :disabled="props.registering"
        class="inline-flex min-h-10 flex-1 items-center justify-center rounded-md bg-primary px-3 text-base font-medium text-on-primary transition-colors hover:bg-primary-hover disabled:pointer-events-none disabled:opacity-50"
        @click="emit('register')"
      >
        {{ props.registering ? 'Registering...' : 'Register' }}
      </button>
    </div>
  </div>
</template>
<!--
  Vue style
-->
<style lang="css"></style>
