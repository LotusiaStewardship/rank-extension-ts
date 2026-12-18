<script lang="ts" setup>
/**
 * The glance footer (DEV-632): one full-width primary action pinned above
 * the price line. A funded wallet opens the workspace; an empty one
 * offers Receive and Give with a quiet Open workspace link. The browser
 * guard holds: Firefox has no side panel, so every workspace affordance
 * compiles out of its build and the footer keeps the price line only.
 */
/** Vue components */
import { LLink } from '@lotusia/ui'
/** Modules */
import { canOpenWorkspace, type WorkspaceRoute } from '@/entrypoints/popup/open-workspace'
/**
 * Vue properties
 */
const props = defineProps<{
  /** The wallet holds no Lotus, so Receive and Give replace the workspace button */
  empty: boolean
  /** The configured vote price, in XPI */
  price: string
}>()
/**
 * Vue emits
 */
const emit = defineEmits<{
  receive: []
  give: []
  'open-workspace': [route?: WorkspaceRoute]
}>()
/**
 * Constants
 */
/** Firefox keeps the popup only: the constant compiles the affordances out of its build */
const showWorkspace = canOpenWorkspace()
</script>
<!--
  Vue template
-->
<template>
  <footer class="grid gap-2 border-t border-border px-3.5 pb-3 pt-2.5">
    <button
      v-if="!props.empty && showWorkspace"
      type="button"
      class="inline-flex min-h-10 w-full items-center justify-center rounded-md bg-primary px-3 text-[16px] font-medium text-on-primary transition-colors hover:bg-primary-hover"
      @click="emit('open-workspace', 'default')"
    >
      Open workspace
    </button>
    <div v-else-if="props.empty" class="grid grid-cols-2 gap-2">
      <button
        type="button"
        class="inline-flex min-h-10 items-center justify-center rounded-md bg-primary px-3 text-[16px] font-medium text-on-primary transition-colors hover:bg-primary-hover"
        @click="emit('receive')"
      >
        Receive
      </button>
      <button
        type="button"
        class="inline-flex min-h-10 items-center justify-center rounded-md border border-border-strong bg-surface-raised px-3 text-[13px] font-medium text-content transition-colors hover:border-content-muted"
        @click="emit('give')"
      >
        Give
      </button>
    </div>
    <p
      class="flex items-baseline justify-between gap-2.5 font-mono text-xs text-content-muted"
    >
      <span data-numeric>{{ props.price }} XPI per vote</span>
      <LLink
        v-if="showWorkspace"
        href="#workspace"
        @click.prevent="emit('open-workspace', props.empty ? 'default' : 'curation')"
      >
        {{ props.empty ? 'Open workspace' : 'Change in workspace' }}
      </LLink>
    </p>
  </footer>
</template>
<!--
  Vue style
-->
<style lang="css"></style>
