<script lang="ts" setup>
/** Vue components */
import { LEmptyState } from '@lotusia/ui'
/**
 * Vue prop drilling
 */
const props = defineProps<{
  /** The placeholder page's name, as the empty state's title */
  pageLabel: string
}>()
</script>
<!--
  Vue template
-->
<template>
  <LEmptyState>
    <template #title>{{ props.pageLabel }}</template>
    <template #description>
      This page is a placeholder. The full workspace page ships in a later
      release.
    </template>
  </LEmptyState>
</template>
<!--
  Vue style
-->
<style lang="css"></style>
