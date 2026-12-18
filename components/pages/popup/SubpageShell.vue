<script lang="ts" setup>
/**
 * The subpages' shared chrome (DEV-643, mockup frames 32-39): the quiet
 * "Back to the glance" link, then the page title. Both subpages keep the
 * glance's header above this shell; the screen owns the rest of the
 * height, and no footer is repeated.
 */
/**
 * Vue properties
 */
const props = defineProps<{
  /** The page title, set in the serif face */
  title: string
}>()
/**
 * Vue emits
 */
const emit = defineEmits(['back'])
</script>
<!--
  Vue template
-->
<template>
  <div>
    <div class="pb-1">
      <a
        href="#glance"
        data-testid="back-to-glance"
        class="-ml-0.5 inline-flex min-h-[28px] items-center gap-1 px-0.5 text-xs font-medium text-content-muted no-underline transition-colors hover:text-content [@media(pointer:coarse)]:min-h-11"
        @click.prevent="emit('back')"
      >
        <svg
          class="size-3 flex-none"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          aria-hidden="true"
        >
          <path d="M10 3.5 5.5 8l4.5 4.5" />
        </svg>
        Back to the glance
      </a>
    </div>
    <h1
      class="mb-3 font-serif text-2xl font-medium leading-[1.1] tracking-[-0.015em] text-content"
    >
      {{ props.title }}
    </h1>
    <slot />
  </div>
</template>
<!--
  Vue style
-->
<style lang="css"></style>
