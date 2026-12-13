<script lang="ts" setup>
/**
 * The onboarding ready step (DEV-634, mockup frame 12): the summary card
 * with the address, the vote amount, and the registration outcome. The
 * two ways out, Done and Open workspace, live in the shell's pinned
 * footer (DEV-652): Done returns to the glance, Open workspace opens the
 * side panel where the browser has one.
 */
/** Modules */
import { shortenAddress } from '@/entrypoints/popup/glance'
/**
 * Vue properties
 */
const props = defineProps<{
  /** The full wallet address, shown shortened */
  address: string
  /** The stored vote amount, in XPI */
  voteAmount: string
  /** Whether the wallet registered with the Stewardship */
  registered: boolean
}>()
</script>
<!--
  Vue template
-->
<template>
  <div class="flex grow flex-col gap-2">
    <h2 class="font-serif text-3xl font-medium leading-[1.08] tracking-tight text-content">
      You are ready.
    </h2>
    <p class="text-base leading-normal text-content-muted">
      The wallet lives here. The votes live on chain.
    </p>
    <section class="mt-2 rounded-lg border border-border bg-surface-raised p-3">
      <dl class="grid">
        <div class="flex items-baseline justify-between gap-3 py-1.5">
          <dt class="text-xs text-content-muted">Address</dt>
          <dd
            data-testid="onboarding-ready-address"
            class="m-0 whitespace-nowrap font-mono text-xs text-content"
          >
            {{ shortenAddress(props.address) }}
          </dd>
        </div>
        <div class="flex items-baseline justify-between gap-3 border-t border-border py-1.5">
          <dt class="text-xs text-content-muted">Vote amount</dt>
          <dd
            data-testid="onboarding-ready-vote-amount"
            data-numeric
            class="m-0 whitespace-nowrap font-mono text-base text-content"
          >
            {{ props.voteAmount }} XPI
          </dd>
        </div>
        <div class="flex items-baseline justify-between gap-3 border-t border-border py-1.5">
          <dt class="text-xs text-content-muted">Registration</dt>
          <dd
            data-testid="onboarding-ready-registration"
            class="m-0 text-xs"
            :class="props.registered ? 'font-sans text-success' : 'font-sans text-content-muted'"
          >
            {{ props.registered ? 'Registered' : 'Not registered' }}
          </dd>
        </div>
      </dl>
    </section>
    <p class="mt-auto text-xs leading-snug text-content-muted">
      You can change the amount later in Curation.
    </p>
  </div>
</template>
<!--
  Vue style
-->
<style lang="css"></style>
