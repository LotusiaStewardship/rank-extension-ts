<script lang="ts" setup>
/** Vue components */
import LoadingSpinnerMessage from '@/components/LoadingSpinnerMessage.vue'
import HomeMyStats from './home/HomeMyStats.vue'
import RegisterInstance from '@/components/forms/RegisterInstance.vue'
/** Types */
import type { Ref, ShallowRef } from 'vue'
import type { Unwatch as UnwatchFunction } from 'wxt/utils/storage'
import type { ScriptChunkPlatformUTF8 } from 'xpi-ts/lib/lokad'
import type { AuthenticateHeader, AuthorizationHeader } from '@/entrypoints/background/modules/instance'
import type { BlockDataSig } from '@/entrypoints/background/stores/instance'
/** Modules */
import { InstanceTools } from '@/entrypoints/background/modules/instance'
import { instanceStore } from '@/entrypoints/background/stores/instance'
import { instanceMessaging, walletMessaging } from '@/entrypoints/background/messaging'
import { WalletTools } from '@/entrypoints/background/modules/wallet'
import { authorizedFetch } from '@/utils/functions'
import { statsAuthorizationHeader } from '@/entrypoints/popup/stats-auth'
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
type RankStatistics = {
  ranking: string
  votesPositive: number
  votesNegative: number
}
type TopProfile = {
  total: RankStatistics
  changed: RankStatistics & {
    rate: string
  }
  votesTimespan: string[]
  profileId: string
  platform: ScriptChunkPlatformUTF8
}
type TopPost = TopProfile & {
  postId: string
}
type Tab = 'myStats' | 'topProfiles' | 'topPosts'
/** Tab strip entries; the titles are the rendered tab labels */
const tabs: { name: Tab; title: string }[] = [
  { name: 'myStats', title: 'My Stats' },
  { name: 'topProfiles', title: 'Trending Profiles' },
  { name: 'topPosts', title: 'Trending Posts' },
]
/** Twitter URL generator */
const Twitter = {
  url: 'https://x.com',
  profileUrl(profileId: string) {
    return `${this.url}/${profileId}`
  },
  postUrl(profileId: string, postId: string) {
    return `${this.url}/${profileId}/status/${postId}`
  },
}
/** RANK API endpoint */
const API = {
  url: 'https://rank.lotusia.org/api/v1',
  myStatsSummary() {
    return `${this.url}/wallet/summary/${instanceId.value}/${walletScriptPayload.value}`
  },
  topProfiles() {
    return `${this.url}/stats/profiles/top-ranked/today`
  },
  topPosts() {
    return `${this.url}/stats/posts/top-ranked/today`
  },
}
/**
 * Vue refs
 */
const watchers: Map<'instanceId' | 'registered', UnwatchFunction> = new Map()
/** My stats */
const myStats: Ref<MyStats | null> = ref(null)
/** Top 5 daily profiles */
const topProfiles: Ref<TopProfile[]> = ref([])
/** Top 5 daily posts */
const topPosts: Ref<TopPost[]> = ref([])
/** Active tab */
const activeTab: ShallowRef<Tab> = shallowRef('myStats')
/** Loading message */
const loadingMessage: Ref<string> = ref('')
/** Auto-update interval */
const interval: Ref<number> = ref(0)
/** Instance ID */
const instanceId: ShallowRef<string> = shallowRef('')
/** Current status of extension registration with Lotusia Stewardship */
const registerStatus: ShallowRef<boolean> = shallowRef(false)
/** Current authorization header */
const authorizationHeader = ref('')
/** Current wallet script payload */
const walletScriptPayload = inject('wallet-script-payload') as ShallowRef<string>
/**
 * Functions
 */
/** Window functions */
const { setInterval, clearInterval } = window
/**
 * Get home page data
 */
async function hydrateHomePage() {
  if (instanceId.value && walletScriptPayload.value) {
    myStats.value = (await getMyStats()) || ({} as MyStats)
  }
  topProfiles.value = await getTopProfiles()
  topPosts.value = await getTopPosts()
}
/**
 * Get my stats with the stored authorization header; a rejected header
 * starts a new BlockDataSig challenge round and retries once with it
 * @returns {Promise<MyStats>} The wallet activity summary; empty when unauthorized
 */
async function getMyStats(): Promise<MyStats> {
  loadingMessage.value = 'Fetching stats...'
  try {
    const result = await authorizedFetch(API.myStatsSummary(), {
      Authorization: authorizationHeader.value,
    })
    return result[0] as MyStats
  } catch (headers) {
    const result = await createAuthorizationHeader(headers as Headers)
    if (result) {
      // store the new authorization header for reuse until the API rejects it
      await instanceStore.setAuthorizationHeader(result)
      authorizationHeader.value = result
      return await getMyStats()
    }
    return {} as MyStats
  }
}
/**
 * Get top profiles
 * @returns {Promise<TopProfile[]>}
 */
async function getTopProfiles(): Promise<TopProfile[]> {
  try {
    const result = await fetch(API.topProfiles())
    return (await result.json()) as TopProfile[]
  } catch (e) {
    console.error('failed to fetch trending profiles', e)
    return []
  }
}
/**
 * Get top posts
 * @returns {Promise<TopPost[]>}
 */
async function getTopPosts(): Promise<TopPost[]> {
  try {
    const result = await fetch(API.topPosts())
    return (await result.json()) as TopPost[]
  } catch (e) {
    console.error('failed to fetch trending posts', e)
    return []
  }
}
/**
 * Create a new authorization header from the challenge of a 401 response
 * @param headers - The response headers of an unauthorized API response
 * @returns {Promise<AuthorizationHeader | null>} The new header; null when no challenge can be answered
 */
async function createAuthorizationHeader(
  headers: Headers,
): Promise<AuthorizationHeader | null> {
  if (!instanceId.value || !walletScriptPayload.value) {
    loadingMessage.value = 'Awaiting instance ID...'
    return null
  }
  loadingMessage.value = 'Refreshing auth data...'
  // an unauthorized response carries the WWW-Authenticate challenge this
  // round answers; without one there is nothing to sign
  const authenticateHeader = headers.get('www-authenticate') as AuthenticateHeader | null
  if (!authenticateHeader) {
    console.error('unauthorized response carried no www-authenticate challenge')
    return null
  }
  const blockData: BlockDataSig | null = InstanceTools.parseAuthenticateHeader(authenticateHeader)
  if (!blockData) {
    console.error('failed to parse authenticate header', authenticateHeader)
    return null
  }
  // sign the payload with the stored signing key for one-time use
  return await statsAuthorizationHeader(
    blockData,
    instanceId.value,
    walletScriptPayload.value,
    signWithWalletKey,
  )
}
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
 * Vue lifecycle hooks
 */
onMounted(async () => {
  // hydrate refs from storage
  instanceId.value = await instanceStore.getInstanceId()
  authorizationHeader.value = await instanceStore.getAuthorizationHeader()
  registerStatus.value = await instanceStore.getRegisterStatus()
  watchers.set(
    'instanceId',
    instanceStore.instanceIdStorageItem.watch(newInstanceId => {
      instanceId.value = newInstanceId
    }),
  )
  watchers.set(
    'registered',
    instanceStore.registeredStorageItem.watch(newStatus => {
      registerStatus.value = Boolean(newStatus)
    }),
  )
  // hydrate refs from RANK API
  await hydrateHomePage()
  // set up auto-update interval if not already set
  if (!interval.value) {
    interval.value = setInterval(hydrateHomePage, 5_000)
  }
})
onBeforeUnmount(() => {
  clearInterval(interval.value)
  watchers.forEach(unwatch => unwatch())
})
</script>

<template>
  <div>
    <!--
      The registration opt-in: the backend registration path and onboarding
      fund exist; the instance id is signed with the wallet key on opt-in.
      The Steward may veto this line (DEV-559 scope note).
    -->
    <RegisterInstance
      v-if="instanceId && !registerStatus"
      class="mb-4"
    />
    <div class="flex border-b border-border" role="tablist">
      <button
        v-for="tab in tabs"
        :key="tab.name"
        type="button"
        role="tab"
        :aria-selected="activeTab === tab.name"
        class="px-4 py-2 -mb-px text-sm font-medium border-b-2 transition-colors"
        :class="activeTab === tab.name
          ? 'border-primary text-primary-text'
          : 'border-transparent text-content-muted hover:text-content'"
        @click="activeTab = tab.name"
      >
        {{ tab.title }}
      </button>
    </div>
    <div v-show="activeTab === 'myStats'" role="tabpanel">
      <LoadingSpinnerMessage v-if="!myStats" :message="loadingMessage" />
      <HomeMyStats v-else :data="myStats" />
    </div>
    <div v-show="activeTab === 'topProfiles'" role="tabpanel">
      <template v-for="({ profileId, changed, total, platform }, index) in topProfiles" :key="index">
        <div class="flex py-2 px-6">
          <div class="flex-grow items-start text-left">
            <a :href="Twitter.profileUrl(profileId)" target="_blank" rel="noopener noreferrer">
              <h6 class="text-sm font-semibold text-content" :title="profileId">{{
                profileId
              }}</h6>
            </a>
            <p class="text-sm text-content-muted">{{ platform }}</p>
          </div>
          <div class="flex-grow items-end text-right">
            <h6 class="text-sm font-semibold text-content" title="total">+{{
              toMinifiedNumber(changed.ranking, 1_000_000)
              }}&nbsp;XPI</h6>
            <p class="text-sm text-primary-text">{{
              toMinifiedNumber(total.ranking, 1_000_000)
              }}&nbsp;XPI</p>
          </div>
        </div>
      </template>
    </div>
    <div v-show="activeTab === 'topPosts'" role="tabpanel">
      <template v-for="(
{ profileId, postId, changed, total, platform }, index
        ) in topPosts" :key="index">
        <div class="flex py-2 px-6">
          <div class="flex-grow justify-start">
            <a :href="Twitter.postUrl(profileId, postId)" target="_blank" rel="noopener noreferrer">
              <h6 class="text-sm font-semibold text-content" :title="profileId">
                {{ profileId }}</h6>
            </a>
            <p class="text-sm text-content-muted">{{ platform }}&nbsp;<span class="text-xs">post</span></p>
          </div>
          <div class="flex-grow items-end text-right">
            <h6 class="text-sm font-semibold text-content" title="total">+{{
              toMinifiedNumber(changed.ranking, 1_000_000)
              }}&nbsp;XPI</h6>
            <p class="text-sm text-primary-text">{{
              toMinifiedNumber(total.ranking, 1_000_000)
              }}&nbsp;XPI</p>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>
