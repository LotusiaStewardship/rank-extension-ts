<script setup lang="ts">
/** Vue components */
import { LContainer } from '@lotusia/ui'
import Header from '@/components/Header.vue'
import Footer from '@/components/Footer.vue'
import HomePage from '@/components/pages/Home.vue'
import ReceiveLotusPage from '@/components/pages/ReceiveLotus.vue'
import GiveLotusPage from '@/components/pages/GiveLotus.vue'
import SettingsPage from '@/components/pages/Settings.vue'
import LoadingSpinnerMessage from '@/components/LoadingSpinnerMessage.vue'
/** Types */
import type { Unwatch as UnwatchFunction } from 'wxt/utils/storage'
import type {
  UIWalletState,
  WalletBalance,
} from '@/entrypoints/background/stores/wallet'
/** Modules */
import { walletMessaging } from '@/entrypoints/background/messaging'
import { walletStore } from '@/entrypoints/background/stores/wallet'
import { WalletBuilder } from '@/entrypoints/background/modules/wallet'
/**
 * Local types
 */
export type StorageWatcher = 'balance'
export type Page = 'home' | 'receive' | 'give' | 'settings'
/**
 * Constants
 */
const { sendMessage } = walletMessaging
/** Map of storage watchers */
const watchers: Map<StorageWatcher, UnwatchFunction> = new Map()
/** Current spendable Lotus balance */
const walletBalance = ref<WalletBalance>({
  total: '0',
  spendable: '0',
})
/** Current Lotus address for send/receive/RANK */
const walletAddress = shallowRef('')
/** Current Lotus scriptPayload for API calls */
const walletScriptPayload = shallowRef('')
/** Loading message */
const loadingMessage = shallowRef('Initializing...')
/** Which page to display */
const activePage = shallowRef<Page>('home')
/**
 * View computed properties
 */
/** This is true to indicate that all required runtime values have been initialized */
const initialized = computed(
  () =>
    Boolean(walletAddress.value) && Boolean(walletScriptPayload.value),
)
/**
 * Vue prop drilling
 */
provide('wallet-script-payload', walletScriptPayload)
/**
 * Vue lifecycle hooks
 */
/** Watchers must not outlive the popup document */
onBeforeUnmount(() => {
  watchers.forEach(unwatch => unwatch())
})
onBeforeMount(() => {
  watchers.set(
    'balance',
    walletStore.balanceStorageItem.watch(
      newValue => (walletBalance.value = newValue as WalletBalance),
    ),
  )
})
onMounted(() => initialize())
/**
 * Functions
 */
/**
 * Initializes the wallet by either using the provided seed phrase or generating a new one.
 * @param seedPhrase The optional seed phrase to use for wallet setup
 */
async function getWalletState(
  seedPhrase?: string,
): Promise<UIWalletState | undefined> {
  // use the provided seed phrase to generate new walletState
  if (seedPhrase) {
    return await sendMessage('popup:initializeWallet', seedPhrase)
  }
  // check for existing seed phrase
  const hasSeedPhrase = await walletStore.hasSeedPhrase()
  // if no seed phrase, generate new seed and build walletState
  if (!hasSeedPhrase) {
    return await sendMessage(
      'popup:initializeWallet',
      WalletBuilder.newMnemonic().toString(),
    )
  }
  // load and return existing walletState; the background answers undefined
  // while its wallet manager has no runtime (its init failed at startup)
  return await sendMessage('popup:loadWalletState', undefined)
}
/**
 * Applies the provided wallet state to the Vue refs for runtime operation.
 * Restoring a seed phrase re-runs this with the new phrase. Consolidation
 * is user-invoked from the Settings page (DEV-559 decision); initialization
 * never defragments the wallet.
 * @param seedPhrase The optional seed phrase to restore the wallet from
 */
async function initialize(seedPhrase?: string): Promise<void> {
  // clear the runtime values so a restore rebuilds them from scratch
  walletAddress.value = ''
  walletScriptPayload.value = ''
  const walletState = await getWalletState(seedPhrase)
  if (!walletState) {
    loadingMessage.value = 'Waiting for the wallet to initialize...'
    return
  }
  // update reactive values to complete initialization
  walletAddress.value = walletState.address
  walletBalance.value = walletState.balance
  walletScriptPayload.value = walletState.scriptPayload
}
</script>
<!--
  Vue template
-->
<template>

  <header class="shrink-0">
    <Header :total-balance="walletBalance.total" />
  </header>
  <main class="grow overflow-y-auto hidden-scrollbar">
    <LoadingSpinnerMessage v-if="!initialized" :message="loadingMessage" />
    <template v-else>
      <LContainer width="app">
        <HomePage v-if="activePage === 'home'" />
        <ReceiveLotusPage :address="walletAddress" v-else-if="activePage == 'receive'" />
        <GiveLotusPage :spendable-balance="walletBalance.spendable" v-else-if="activePage == 'give'" />
        <SettingsPage @restore-seed-phrase="initialize" v-else-if="activePage == 'settings'" />
      </LContainer>
    </template>
  </main>
  <footer class="shrink-0">
    <Footer v-show="initialized" @active-page="activePage = $event" />
  </footer>
</template>
<!--
  Vue style
-->
<style lang="css">
.hidden-scrollbar {
  scrollbar-width: none;
}

.hidden-scrollbar::-webkit-scrollbar {
  display: none;
}

textarea {
  resize: none !important;
}
</style>
