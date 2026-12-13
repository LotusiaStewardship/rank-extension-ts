<!--
  Copyright 2025 The Lotusia Stewardship
  Github: https://github.com/LotusiaStewardship
  License: MIT
-->
<script lang="ts" setup>
/**
 * The blurred-post overlay widget (Shadow Overlay context, ADR-006). Mounted once per blurred
 * post, inside that post's own shadow root. The model has no blur component, so this composes
 * plain elements only: a neutral label sentence and an underlined reveal control over a plain
 * button element (design reference frame 29). The label never judges the post; it names the
 * reader's own setting. Themed from the model's semantic roles and radii, so it presents as
 * the same brand as every other Lotusia surface (DEV-245). The base contract's focus ring
 * comes from `@lotusia/ui/base.css`, injected into the same shadow root.
 */
defineProps<{
  /** The post the blurred article belongs to; surfaced on the element for handlers and diagnostics */
  postId: string
}>()

defineEmits<{
  /** The viewer asked to see the blurred post; the mount routes this to the extension's existing reveal handler */
  reveal: []
}>()
</script>

<template>
  <!--
    Geometry mirrors the old `.blurred > button` host rule: a control floating over the blurred
    article, resolving against the same containing block the plain button had, because the shadow
    host is unpositioned. In the guest article mode the mount styles the host as an unresponsive
    box over the article instead (`pointer-events: none`), so the control re-enables its own
    pointer events to stay clickable. No focus styles are needed here; `:focus-visible` in
    `@lotusia/ui/base.css` already draws the contract's ring inside this boundary.
  -->
  <button
    type="button"
    class="pointer-events-auto absolute left-[5%] top-[30%] w-[90%] flex flex-col items-center justify-center gap-2 rounded-xl border border-strong bg-surface px-[4%] py-[3%] text-content cursor-pointer hover:bg-surface-raised"
    :data-post-id="postId"
    @click="$emit('reveal')"
  >
    <span class="text-[13px] font-medium text-content-muted">Hidden by your settings</span>
    <span class="text-[13px] underline underline-offset-2">Show post</span>
  </button>
</template>
