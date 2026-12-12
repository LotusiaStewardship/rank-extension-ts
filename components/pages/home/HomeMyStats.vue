<script setup lang="ts">
import { LKeyValue, LStat } from '@lotusia/ui'
/**
 * Local types
 */
type MyStats = {
  firstSeen: string
  lastSeen: string
  scriptPayload: string
  totalSats: string
  totalVotes: number
}
/**
 * Vue properties
 */
const props = defineProps<{
  data: MyStats | null
}>()

/**
 * Computed properties for formatting
 */
const formattedTotalSats = computed(() => {
  return toMinifiedNumber(props.data?.totalSats || 0, 1_000_000)
})

const formattedTotalVotes = computed(() => {
  return props.data?.totalVotes?.toLocaleString() || '0'
})

const formattedFirstSeen = computed(() => {
  return props.data?.firstSeen
    ? new Date(props.data.firstSeen).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric'
    })
    : ''
})

const formattedLastSeen = computed(() => {
  return props.data?.lastSeen
    ? new Date(props.data.lastSeen).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric'
    })
    : ''
})

/** The activity timeline rows, terms and descriptions as data */
const activityItems = computed(() => [
  { term: 'First Seen', description: formattedFirstSeen.value },
  { term: 'Last Seen', description: formattedLastSeen.value },
])
</script>

<template>
  <div class="space-y-6">
    <!-- Main Stats Cards -->
    <div class="flex flex-row gap-4">
      <!-- Burned Today -->
      <LStat class="flex-1" label="Burned Today" :value="formattedTotalSats" unit="XPI" />
      <!-- Total Votes -->
      <LStat class="flex-1" label="Total Votes" :value="formattedTotalVotes" />
    </div>

    <!-- Activity Timeline -->
    <LKeyValue :items="activityItems" />
  </div>
</template>
