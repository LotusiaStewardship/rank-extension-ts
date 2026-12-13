<script lang="ts" setup>
/**
 * The onboarding register step (DEV-634, mockup frame 10): the three
 * confirmed program benefits and the note that says voting works either
 * way. The Register and Not now actions are peers in the shell's pinned
 * footer (DEV-652); declining is a decision, not a dismissal. The copy
 * names no cadence: the repo copy confirms the news bulletin, the
 * engagement rewards, and the onboarding fund, nothing monthly.
 */
/**
 * Vue properties
 */
const props = defineProps<{
  /** The quiet failure line, empty while none */
  error: string
}>()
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
  </div>
</template>
<!--
  Vue style
-->
<style lang="css"></style>
