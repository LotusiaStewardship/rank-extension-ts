<!--
  Copyright 2025 The Lotusia Stewardship
  Github: https://github.com/LotusiaStewardship
  License: MIT
-->
<script lang="ts" setup>
/**
 * The post vote controls island (DEV-558). Mounted once per post action row,
 * inside that row's own shadow root, composing LVoteControl: the design model's
 * overlay-legal vote pill, classified in the ui package's overlay manifest as
 * the injected vote affordance itself. The vocabulary is the public one, and
 * the component speaks it on its own: Endorse and Flag, never Upvote/Downvote.
 */
import { LVoteControl } from '@lotusia/ui'
import type { VoteDirection, VoteState } from '@lotusia/ui'

defineProps<{
  /** The post the controls belong to; surfaced for diagnostics */
  postId: string
  /** The author the vote addresses; names the control for assistive tech */
  profileId: string
  /** The control's vote state: live, locked while a cast is in flight, or the cast vote */
  voteState: VoteState
  /** Why the control is locked; shown while the vote transaction is casting */
  lockedReason?: string
}>()

defineEmits<{
  /** The viewer chose a direction; the mount routes this to the wallet intent handler */
  vote: [direction: VoteDirection]
}>()
</script>

<template>
  <LVoteControl
    size="sm"
    labels="tooltip"
    :state="voteState"
    :locked-reason="lockedReason"
    :label="`Post by @${profileId}`"
    @vote="$emit('vote', $event)"
  />
</template>
