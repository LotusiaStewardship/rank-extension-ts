<!--
  Copyright 2025 The Lotusia Stewardship
  Github: https://github.com/LotusiaStewardship
  License: MIT
-->
<script lang="ts" setup>
/**
 * The post rank strip island (DEV-633). Mounted once per post, below X's
 * action row, inside its own shadow root. Composes the design model's
 * overlay-legal widgets: `LVoteControl` sm for the vote pill and
 * `LRankSignalBar` for the sentiment row, with `LInlineNotice` for the
 * failure, insufficient-funds, and no-wallet notices. The 74px band is the
 * approved look: one hairline, three rows, the same height blind and
 * revealed, so a vote never moves the timeline. Every state it can render
 * arrives as a `StripState` from `strip.ts`; this component computes
 * nothing.
 *
 * LAYOUT NOTE: `LRankSignalBar` stacks its revealed percent above the
 * track; the approved strip look lays the same nodes inline in one 16px
 * row. The strip composes that layout in the stylesheet below without
 * touching the component's accessible core: the `role="img"` track with
 * its labels, the built-in screen-reader blind hint, and the tier classes
 * are the component's own. The strip's own rows draw the visible copy and
 * the meter's meta slot carries the revealed referent; the cue slot stays
 * empty because row 3 draws the blind sentence.
 */
import { computed } from 'vue'
import { LInlineNotice, LRankSignalBar, LVoteControl } from '@lotusia/ui'
import type { VoteDirection } from '@lotusia/ui'
import type { StripState } from './strip'
import { friendlyNodeReason } from '@/utils/error-codes'
import {
  controlLabelFromStrip,
  controlStateFromStrip,
  lockedReasonFromStrip,
  pricePerVoteLabel,
  priceXPI,
  rankTierForCounts,
} from './strip'

const props = defineProps<{
  /** The post the strip belongs to; surfaced for diagnostics */
  postId: string
  /** The author the vote addresses */
  profileId: string
  /** The strip's state, mapped by strip.ts */
  state: StripState
  /** The configured vote amount, in satoshis; the price reads from it */
  voteAmountSats: string
  /** Destination of the How voting works link */
  howHref: string
  /** Destination that opens the extension's own workspace */
  openHref: string
}>()

const emit = defineEmits<{
  /** The viewer chose a direction; the mount routes this to the wallet cast */
  vote: [direction: VoteDirection]
  /** The viewer asked to retry the failed cast */
  retry: []
}>()

/** The standing price cue, visible in every voting state */
const priceLabel = computed(() => pricePerVoteLabel(props.voteAmountSats))

/** The vote amount in XPI, for the insufficient-funds claim */
const priceXpi = computed(() => priceXPI(props.voteAmountSats))

/** The reveal the strip preserves across a cast or a failure, if any */
const reveal = computed(() =>
  'reveal' in props.state ? props.state.reveal : null,
)

const controlState = computed(() => controlStateFromStrip(props.state))
const controlLabel = computed(() => controlLabelFromStrip(props.state))
const lockedReason = computed(() => lockedReasonFromStrip(props.state))

/**
 * The signal bar's two states follow the tally: blind while no counts are
 * cached (rest, guest, a first cast, a tally still in flight), revealed
 * once the user's unlock has numbers to show.
 */
const signalState = computed(() =>
  reveal.value?.counts ? 'revealed' : 'blind',
)
const signalRatio = computed(() => reveal.value?.counts?.ratio ?? 0)
const signalTier = computed(() => {
  const counts = reveal.value?.counts
  return counts ? rankTierForCounts(counts) : undefined
})
/** The meter's accessible name, in the strip frames' words for each state */
const signalLabel = computed(() => {
  if (signalState.value === 'revealed') {
    return 'Revealed sentiment on this post'
  }
  return props.state.kind === 'guest' ? 'Sentiment hidden' : 'Sentiment hidden until you vote'
})

/** The failure notice's reason, verbatim from the node */
const failureReason = computed(() =>
  props.state.kind === 'failure' ? props.state.failure.reason : '',
)

/**
 * The friendly line for the failure's node reason (DEV-646): the Details
 * disclosure leads with it, and the verbatim reason follows.
 */
const friendlyFailureReason = computed(() =>
  friendlyNodeReason(failureReason.value),
)

/** The insufficient-funds claim, with the configured price */
const insufficientClaim = computed(
  () => `This vote needs ${priceXpi.value} XPI. The wallet does not have it.`,
)

/** The direction word for the on-chain note, in the public vocabulary */
function directionWord(direction: VoteDirection): string {
  return direction === 'endorse' ? 'Endorse' : 'Flag'
}
</script>

<template>
  <div class="rank-strip-root" :data-post-id="postId" :data-profile-id="profileId">
    <div
      class="rank-strip"
      :aria-busy="state.kind === 'casting' ? 'true' : undefined"
    >
      <!--
        Row 1: the vote control (or the guest cue) and the price. The price
        is visible before the click, in every voting state.
      -->
      <div class="strip-row1">
        <template v-if="state.kind === 'guest'">
          <a class="l-link" :href="openHref" target="_blank" rel="noreferrer"
            >Open the extension to see sentiment</a
          >
          <div class="strip-meta">
            <a class="l-link" :href="howHref" target="_blank" rel="noreferrer"
              >How voting works</a
            >
          </div>
        </template>
        <template v-else>
          <LVoteControl
            size="sm"
            labels="tooltip"
            :state="controlState"
            :label="controlLabel"
            :locked-reason="lockedReason"
            @vote="$emit('vote', $event)"
          />
          <div class="strip-meta">
            <span data-numeric>{{ priceLabel }}</span>
            <a class="l-link" :href="howHref" target="_blank" rel="noreferrer"
              >How voting works</a
            >
          </div>
        </template>
      </div>
      <!--
        Row 2: the sentiment signal, the same 16px row blind and revealed.
      -->
      <div class="strip-signal">
        <LRankSignalBar
          :state="signalState"
          :label="signalLabel"
          :ratio="signalRatio"
          :tier="signalTier"
        >
          <template #meta>
            <span class="strip-signal-meta">positive</span>
          </template>
        </LRankSignalBar>
      </div>
      <!--
        Row 3: the cue. Rest and guest say the blind sentence; a cast says
        what is happening; a reveal says the counts and what is on chain.
      -->
      <div class="strip-row3" data-numeric>
        <template v-if="state.kind === 'casting'">
          <span>Casting vote. Both directions are locked.</span>
          <span class="strip-progress" aria-hidden="true"><i /></span>
        </template>
        <template v-else-if="reveal?.counts">
          <span class="counts"
            ><b>{{ reveal.counts.endorse }} Endorse</b> ·
            <b>{{ reveal.counts.flag }} Flag</b></span
          >
          <span class="mut"
            >· Your {{ directionWord(reveal.direction) }} is on chain</span
          >
        </template>
        <template v-else-if="reveal">
          <span
            >Your {{ directionWord(reveal.direction) }} is on chain</span
          >
        </template>
        <template v-else-if="state.kind === 'guest'">
          <span>Sentiment hidden until you vote</span>
          <span class="sr-only">Only a wallet can reveal sentiment.</span>
        </template>
        <template v-else>
          <span>Sentiment hidden until you vote</span>
        </template>
      </div>
    </div>
    <!--
      The notices: in the flow, below the band. Failure carries the ruled
      headline and the node's reason under Details; the wallet states carry
      their own.
    -->
    <div v-if="state.kind === 'failure'" class="strip-notice" role="alert">
      <LInlineNotice
        tone="danger"
        label="Vote not cast"
        eyebrow="Vote not cast"
        claim="The network rejected this vote. Nothing was spent."
      >
        <template #cta>
          <div class="notice-actions">
            <button class="notice-btn" type="button" @click="$emit('retry')">
              Try again
            </button>
            <details>
              <summary>Details</summary>
              <p class="notice-mono">{{ friendlyFailureReason }}</p>
              <p v-if="failureReason" class="notice-mono">
                {{ failureReason }}
              </p>
            </details>
          </div>
        </template>
      </LInlineNotice>
    </div>
    <div v-else-if="state.kind === 'insufficient'" class="strip-notice">
      <LInlineNotice
        tone="warning"
        label="Insufficient funds"
        eyebrow="Not enough Lotus"
        :claim="insufficientClaim"
      >
        <template #cta>
          <a class="l-link" :href="openHref" target="_blank" rel="noreferrer"
            >Receive</a
          >
        </template>
      </LInlineNotice>
    </div>
    <div v-else-if="state.kind === 'no-wallet'" class="strip-notice">
      <LInlineNotice
        tone="info"
        label="Wallet not set up"
        eyebrow="No wallet yet"
        claim="Set up the wallet in the extension to vote and reveal sentiment."
      >
        <template #cta>
          <a class="l-link" :href="openHref" target="_blank" rel="noreferrer"
            >Set up</a
          >
        </template>
      </LInlineNotice>
    </div>
  </div>
</template>

<style scoped>
/*
 * The island wraps the band and its notice, so the host element stays a
 * plain full-width block and the 74px reservation belongs to the band
 * alone.
 */
.rank-strip-root {
  min-width: 0;
}

/*
 * The approved 74px band: one hairline, three rows at 28/16/14, 4px
 * gaps, 4px padding. The sheet sketched a 24px control row; the shipped
 * `LVoteControl` sm is 28px, so row 1 carries the real control's height
 * and the band still holds 74px in every state.
 */
.rank-strip {
  border-top: 1px solid var(--border);
  margin-top: 6px;
  padding: 4px 0;
  height: 74px;
  display: grid;
  grid-template-rows: 28px 16px 14px;
  gap: 4px;
  background: transparent;
  color: var(--content);
  font-family: var(--font-sans);
}

.strip-row1 {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.strip-meta {
  margin-left: auto;
  display: flex;
  align-items: baseline;
  gap: 10px;
  font:
    400 var(--text-xs) / 1 var(--font-mono);
  color: var(--content-muted);
  white-space: nowrap;
}

.strip-meta .l-link {
  font-family: var(--font-sans);
}

.strip-row3 {
  display: flex;
  align-items: center;
  gap: 8px;
  font:
    400 var(--text-xs) / 1 var(--font-mono);
  color: var(--content-muted);
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
}

.strip-row3 .counts {
  color: var(--content-muted);
  flex: none;
}

.strip-row3 .counts b {
  color: var(--content);
  font-weight: 500;
}

.strip-row3 .mut {
  color: var(--content-muted);
  overflow: hidden;
  text-overflow: ellipsis;
}

/*
 * The signal row: `LRankSignalBar` renders its percent stacked above the
 * track; the approved look lays the same nodes inline in this 16px row.
 * The root and its first child dissolve with `display: contents`, so the
 * track, the tier dot, and the percent become direct flex items here
 * (dot and percent after the track, on the model's order rule that the
 * number always travels beside the colour). The component's accessible
 * core, the labelled track and its screen-reader hint, is untouched.
 */
.strip-signal {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 16px;
  min-width: 0;
}

.strip-signal > :deep(*) {
  display: contents;
}

.strip-signal > :deep(*) > div:first-child {
  display: contents;
}

/*
 * The revealed percent pair (the tier dot and the ratio text render as one
 * inline-flex span inside the dissolving row) follows the track, and reads
 * at the strip's 13px floor so the 16px row holds it.
 */
.strip-signal > :deep(*) > div:first-child > span {
  order: 2;
  flex: none;
  font-size: var(--text-xs);
  line-height: 1;
}

.strip-signal > :deep(*) > div[class*='l-rank-signal-track'] {
  order: 0;
  flex: 1;
  min-width: 0;
}

/*
 * The visible referent the strip frames draw after the figure ("89.0%
 * positive"): carried through the component's own meta slot, ordered after
 * the dissolved dot-and-figure span without touching the published
 * component.
 */
.strip-signal-meta {
  order: 3;
  flex: none;
  font:
    400 var(--text-xs) / 1 var(--font-mono);
  color: var(--content-muted);
  white-space: nowrap;
}

/*
 * The casting progress: a small shuttle in the row the cue occupies. The
 * theme's reduced-motion block collapses animation durations globally;
 * the local media query stops the motion entirely.
 */
.strip-progress {
  display: inline-block;
  width: 44px;
  height: 3px;
  border-radius: 2px;
  background: var(--border);
  overflow: hidden;
  flex: none;
}

.strip-progress i {
  display: block;
  width: 40%;
  height: 100%;
  background: var(--content-subtle);
  border-radius: 2px;
  animation: strip-progress-shuttle 1.2s ease-in-out infinite;
}

@media (prefers-reduced-motion: reduce) {
  .strip-progress i {
    animation: none;
  }
}

@keyframes strip-progress-shuttle {
  0% {
    margin-left: 0;
  }
  50% {
    margin-left: 60%;
  }
  100% {
    margin-left: 0;
  }
}

/*
 * The notices: the compact composition below the band (frames 26 and 27).
 */
.strip-notice {
  padding: 6px 0 2px;
}

.notice-actions {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  margin-top: 6px;
  flex-wrap: wrap;
}

.notice-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 28px;
  padding: 0 10px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-md);
  background: var(--surface-raised);
  color: var(--content);
  font:
    500 var(--text-xs) / 1 var(--font-sans);
  cursor: pointer;
  text-align: center;
}

.notice-btn:hover {
  border-color: var(--content-muted);
}

.notice-actions details {
  font-size: var(--text-xs);
}

.notice-actions summary {
  cursor: pointer;
  color: var(--content-muted);
  font-weight: 500;
  list-style: none;
}

.notice-actions summary::-webkit-details-marker {
  display: none;
}

.notice-actions summary::before {
  content: '\25b8\2002';
}

.notice-actions details[open] summary::before {
  content: '\25be\2002';
}

.notice-mono {
  margin: 6px 0 0;
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  line-height: 1.5;
  color: var(--content-muted);
  overflow-wrap: anywhere;
}
</style>
