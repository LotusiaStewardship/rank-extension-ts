<script lang="ts" setup>
/**
 * The glance header (DEV-632): the type-only wordmark and the balance
 * badge, one 52px row. The design model has no monogram here; a 380px
 * header spends its width on the brand and the balance.
 */
/** Vue components */
import { LBadge } from '@lotusia/ui'
/** Modules */
import { toXpiFigure } from '@/entrypoints/popup/glance'
/**
 * Vue properties
 */
const props = defineProps<{
  /** The total balance in satoshis */
  totalBalance: string
}>()
</script>
<!--
  Vue template
-->
<template>
  <header
    class="flex h-13 shrink-0 items-center justify-between gap-2.5 border-b border-border px-3.5"
  >
    <div class="flex min-w-0 items-baseline gap-[7px]">
      <span class="font-serif text-lg font-semibold leading-none tracking-tight">
        Lotusia
      </span>
      <span
        class="font-mono text-xs font-medium uppercase leading-none tracking-[0.13em] text-content-subtle"
      >
        RANK
      </span>
    </div>
    <LBadge class="font-mono tabular-nums" data-numeric>
      {{ toXpiFigure(props.totalBalance) }}&nbsp;XPI
    </LBadge>
  </header>
</template>
<!--
  Vue style
-->
<style lang="css"></style>
