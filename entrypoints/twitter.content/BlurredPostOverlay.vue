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
 * button element, drawn as frame 29's cover: an inset sheet over the blurred post,
 * a 62% translucent wash of the paired background, a 28% muted hairline, and the
 * nearest published radius step. The
 * label never judges the post; it names the reader's own setting. The host carries X's
 * rendered theme as the token contract's `dark`/`light` classes (the same pair the strip
 * hosts get), so these tokens resolve from X's theme, never `prefers-color-scheme`. The
 * base contract's focus ring comes from `@lotusia/ui/base.css`, injected into the same
 * shadow root.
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
    Frame 29's cover, inset over the blurred extent: in the guest article mode the mount
    styles the host as an unresponsive box over the article (`position: absolute; inset: 0;
    pointer-events: none`), so this control fills it and re-enables its own pointer events to
    stay clickable. In the app cell mode the host stays unpositioned and the inset resolves
    against the same post-local containing block the floating control always resolved
    against. No focus styles are needed here; `:focus-visible` in `@lotusia/ui/base.css`
    already draws the contract's ring inside this boundary.
  -->
  <button
    type="button"
    class="blur-cover pointer-events-auto"
    :data-post-id="postId"
    @click="$emit('reveal')"
  >
    <span class="blur-label">Hidden by your settings</span>
    <span class="blur-reveal">Show post</span>
  </button>
</template>

<style scoped>
/*
 * The cover sheet: frame 29's `.blur-cover`. The wash and the hairline are
 * color mixes of the paired semantic roles, so the sheet reads as X's own
 * background holding the blurred post at a glance and the blurred content
 * shows through it. Radius consumes the nearest published step,
 * `--radius-md` (10px): the pinned theme's 6/10/14/20/28px ladder has no
 * 8px step yet; when that step lands upstream, re-pin and consume it.
 */
.blur-cover {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  background: color-mix(in srgb, var(--surface) 62%, transparent);
  border: 1px solid color-mix(in srgb, var(--content-muted) 28%, transparent);
  border-radius: var(--radius-md);
  color: var(--content);
  font-family: var(--font-sans);
  cursor: pointer;
}

.blur-cover:hover {
  background: color-mix(in srgb, var(--surface-raised) 62%, transparent);
}

/*
 * The label names the reader's own setting at the cover's 13px floor; the
 * reveal control is the underlined sentence the old control carried, on the
 * content role so it reads as the actionable line.
 */
.blur-label {
  font-size: 13px;
  font-weight: 500;
  color: var(--content-muted);
}

.blur-reveal {
  font-size: 13px;
  color: var(--content);
  text-decoration: underline;
  text-underline-offset: 2px;
}
</style>
