<script lang="ts" setup>
/**
 * The glance (DEV-632, DEV-766): the popup's one scroll. The wallet card,
 * the user's own activity totals, the registration status, and the
 * notices the states add: the backup reminder (the wallet's backup flag
 * is unset) and the offline notice (warning tone) when the backend stats
 * could not reach the network. The activity totals read the local
 * own-vote ledger through the background's ledger store, the way the
 * panel reads it; the backend stats summary only supplies the Member
 * since date. Vote-to-Reveal ruling: own wallet, own totals, own
 * registration only; no public ranks, no tabs.
 */
/** Vue components */
import { LBadge, LInlineNotice } from '@lotusia/ui'
/** Vue */
import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import GlanceWalletCard from './GlanceWalletCard.vue'
import GlanceActivityCard from './GlanceActivityCard.vue'
/** Types */
import type { Unwatch as UnwatchFunction } from 'wxt/utils/storage'
import type { AuthenticateHeader } from '@/entrypoints/background/modules/instance'
import type { VoteLedgerEntry } from '@/entrypoints/background/stores/vote-ledger'
import type { WalletBalance } from '@/entrypoints/background/stores/wallet'
import type { GlanceStats, StatsStatus } from '@/entrypoints/popup/glance'
/** Modules */
import { InstanceTools } from '@/entrypoints/background/modules/instance'
import { instanceStore } from '@/entrypoints/background/stores/instance'
import { walletStore } from '@/entrypoints/background/stores/wallet'
import {
  panelMessaging,
  walletMessaging,
} from '@/entrypoints/background/messaging'
import { WalletTools } from '@/entrypoints/background/modules/wallet'
import { DEFAULT_RANK_API } from '@/utils/constants'
import { isWalletEmpty, statsSummaryUrl } from '@/entrypoints/popup/glance'
import {
  fetchGlanceStats,
  classifyStatsFailure,
} from '@/entrypoints/popup/glance-stats'
/**
 * Vue properties
 */
const props = defineProps<{
  /** The full wallet address */
  address: string
  /** The wallet balance, last known value from the background store */
  balance: WalletBalance
  /** The wallet script payload the stats request authenticates with */
  scriptPayload: string
}>()
/**
 * Vue emits
 */
const emit = defineEmits(['receive', 'give'])
/**
 * Vue refs
 */
/** Map of storage watchers */
const watchers: Map<'backup' | 'instanceId' | 'registered', UnwatchFunction> =
  new Map()
/** Confirmation that the recovery phrase is backed up; undefined until read */
const backupConfirmed = ref<boolean | undefined>(undefined)
/** Mined instance id the stats request authenticates with */
const instanceId = shallowRef('')
/** Current status of extension registration with Lotusia Stewardship */
const registerStatus = shallowRef(false)
/** The user's own votes, read through the background's ledger store */
const ledgerEntries = shallowRef<VoteLedgerEntry[] | null>(null)
/** The backend wallet activity summary; only Member since reads it */
const stats = ref<GlanceStats | null>(null)
/** The backend stats lifecycle */
const statsStatus = shallowRef<StatsStatus>('loading')
/** Auto-update interval */
const interval = ref(0)
/** Stored authorization header, reused until the API rejects it */
const authorizationHeader = shallowRef('')
/**
 * Functions
 */
/** Window functions */
const { setInterval, clearInterval } = window
/**
 * Sign a payload string with the wallet signing key: the WIF travels from
 * the background over the extension's own channel, the signature is built
 * here, and the key is never persisted in the popup
 * @param payload - The payload string to sign
 * @returns {Promise<string>} The signature
 */
async function signWithWalletKey(payload: string): Promise<string> {
  const signingKey = await walletMessaging.sendMessage(
    'popup:loadSigningKey',
    undefined,
  )
  return WalletTools.signMessage(payload, signingKey)
}
/**
 * Load the user's own votes through the background's ledger store; the
 * read is local and a failed read settles on empty so the activity card
 * never hangs on its skeleton
 */
async function loadLedger(): Promise<void> {
  try {
    ledgerEntries.value =
      (await panelMessaging.sendMessage(
        'panel:getVoteLedger',
        undefined,
      )) ?? []
  } catch (e) {
    ledgerEntries.value = []
    console.error('failed to read the own-vote ledger', e)
  }
}
/**
 * Load the backend wallet activity summary through the BlockDataSig auth
 * round and classify the failure it may end in
 */
async function loadStats(): Promise<void> {
  if (!instanceId.value || !props.scriptPayload) {
    statsStatus.value = 'error'
    return
  }
  try {
    const summaries = await fetchGlanceStats({
      url: statsSummaryUrl(DEFAULT_RANK_API, instanceId.value, props.scriptPayload),
      authorizationHeader: authorizationHeader.value,
      instanceId: instanceId.value,
      scriptPayload: props.scriptPayload,
      sign: signWithWalletKey,
      parseChallenge: headers => {
        const authenticateHeader = headers.get(
          'www-authenticate',
        ) as AuthenticateHeader | null
        return authenticateHeader
          ? InstanceTools.parseAuthenticateHeader(authenticateHeader)
          : null
      },
      storeAuthorizationHeader: async header => {
        await instanceStore.setAuthorizationHeader(header)
        authorizationHeader.value = header
      },
    })
    // The endpoint always answers an array; an empty window has no summary,
    // which renders the ready "Not yet" line
    stats.value = summaries[0] ?? null
    statsStatus.value = 'ready'
  } catch (e) {
    statsStatus.value = classifyStatsFailure(e)
    console.error('failed to load the wallet stats', e)
  }
}
/** Retry the stats load from the failure panel */
async function retryStats(): Promise<void> {
  statsStatus.value = 'loading'
  await loadStats()
}
/**
 * Vue lifecycle hooks
 */
/** Watchers and intervals must not outlive the popup document */
onBeforeUnmount(() => {
  clearInterval(interval.value)
  watchers.forEach(unwatch => unwatch())
})
onMounted(async () => {
  // hydrate refs from storage
  backupConfirmed.value = await walletStore.getBackupConfirmed()
  instanceId.value = (await instanceStore.getInstanceId()) ?? ''
  authorizationHeader.value = await instanceStore.getAuthorizationHeader()
  registerStatus.value = (await instanceStore.getRegisterStatus()) ?? false
  watchers.set(
    'backup',
    walletStore.backupConfirmedStorageItem.watch(confirmed => {
      backupConfirmed.value = Boolean(confirmed)
    }),
  )
  watchers.set(
    'instanceId',
    instanceStore.instanceIdStorageItem.watch(newInstanceId => {
      instanceId.value = newInstanceId ?? ''
    }),
  )
  watchers.set(
    'registered',
    instanceStore.registeredStorageItem.watch(newStatus => {
      registerStatus.value = Boolean(newStatus)
    }),
  )
  // hydrate the local ledger and the backend stats, then keep the stats fresh while open
  await Promise.all([loadLedger(), loadStats()])
  if (!interval.value) {
    interval.value = setInterval(loadStats, 5_000)
  }
})
</script>
<!--
  Vue template
-->
<template>
  <div class="flex flex-col gap-2">
    <!-- The backup reminder: the onboarding flow writes the flag that clears it -->
    <LInlineNotice
      v-if="backupConfirmed === false"
      label="Wallet backup"
      eyebrow="Backup"
      tone="warning"
      claim="Back up your recovery phrase before you receive Lotus."
    />
    <!-- The offline notice carries the warning tone (DEV-632 ruling) -->
    <LInlineNotice
      v-if="statsStatus === 'offline'"
      label="Connection"
      eyebrow="Offline"
      tone="warning"
      claim="Showing your last known balance. Member since has not synced."
    />
    <GlanceWalletCard
      :address="props.address"
      :total-balance="props.balance.total"
      :empty="isWalletEmpty(props.balance.total)"
      @receive="emit('receive')"
      @give="emit('give')"
    />
    <GlanceActivityCard
      :status="statsStatus"
      :stats="stats"
      :entries="ledgerEntries"
      @retry="retryStats"
    />
    <div
      class="mt-1 flex items-center justify-between gap-3 border-t border-border px-0.5 pt-[7px]"
    >
      <span class="text-xs text-content-muted">Stewardship registration</span>
      <LBadge v-if="registerStatus" tone="success">Registered</LBadge>
      <LBadge v-else tone="neutral">Not registered</LBadge>
    </div>
  </div>
</template>
<!--
  Vue style
-->
<style lang="css"></style>
