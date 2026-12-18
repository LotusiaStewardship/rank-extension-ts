<!--
  Copyright 2025 The Lotusia Stewardship
  Github: https://github.com/LotusiaStewardship
  License: MIT
-->
<script lang="ts" setup>
/**
 * The hidden-post card (DEV-662). Mounted once per auto-hidden post, inside
 * the hidden post target's own shadow root, as the only visible content in
 * the place of the blanked post. The card is quiet and neutral: the one
 * sentence names the reader's own setting ("Hidden by your settings"),
 * never the post's reputation, and the control keeps the post reachable in
 * place ("Show post"), the same copy the blurred-post overlay carries.
 * Themed from the model's semantic roles and radii, so it presents as the
 * same brand as every other Lotusia surface. The base contract's focus ring
 * comes from `@lotusia/ui/base.css`, injected into the same shadow root.
 */
defineProps<{
  /** The post the card replaces; surfaced on the element for handlers and diagnostics */
  postId: string
}>()

defineEmits<{
  /** The viewer asked to see the hidden post; the mount routes this to the extension's show handler */
  show: []
}>()
</script>

<template>
  <!--
    Unlike the blurred-post overlay, the card renders in flow: the mount
    styles the shadow host as a full-width block and the target's own
    children are blanked around it, so the button's box is the collapsed
    post's only height. No focus styles are needed here; `:focus-visible`
    in `@lotusia/ui/base.css` already draws the contract's ring inside
    this boundary.
  -->
  <button
    type="button"
    class="flex w-full flex-col items-center justify-center gap-2 rounded-xl border border-strong bg-surface px-[4%] py-[3%] text-content cursor-pointer hover:bg-surface-raised"
    :data-post-id="postId"
    @click="$emit('show')"
  >
    <span class="text-[13px] font-medium text-content-muted">Hidden by your settings</span>
    <span class="text-[13px] underline underline-offset-2">Show post</span>
  </button>
</template>
