<script lang="ts" setup>
/**
 * The popup shell (DEV-632): the glance's chrome, header and footer
 * pinned, body scrollable, one scroll and no tabs. The glance is the
 * home surface; Receive and Give open their subpages (DEV-643, mockup
 * frames 32-39) and a quiet link returns. The Open workspace footer
 * button replaces the floating link the base carried as a placeholder
 * (DEV-629). The first run (DEV-634) opens on the onboarding flow
 * instead of the glance; an existing wallet skips the flow and the
 * glance's backup reminder covers an unconfirmed backup.
 */
/** Vue components */
import { LApp } from '@lotusia/ui'
import GlanceHeader from '@/components/pages/popup/GlanceHeader.vue'
import Glance from '@/components/pages/popup/Glance.vue'
import GlanceFooter from '@/components/pages/popup/GlanceFooter.vue'
import ReceivePage from '@/components/pages/popup/ReceivePage.vue'
import GivePage from '@/components/pages/popup/GivePage.vue'
import LoadingSpinnerMessage from '@/components/LoadingSpinnerMessage.vue'
import Onboarding from './onboarding/Onboarding.vue'
import Migration from './migration/Migration.vue'
/** Types */
import type {
  UIWalletState,
  WalletBalance,
} from '@/entrypoints/background/stores/wallet'
import type { MigrationSummary } from '@/entrypoints/background/modules/migration'
import type { OnboardingStep } from './onboarding/state'
/** Modules */
import { walletMessaging } from '@/entrypoints/background/messaging'
import { walletStore } from '@/entrypoints/background/stores/wallet'
import { migrationStore } from '@/entrypoints/background/stores/migration'
import { settingsStore } from '@/entrypoints/background/stores/settings'
import { resolveStartSurface } from './onboarding/state'
import { isWalletEmpty } from './glance'
import { openWorkspace, type WorkspaceRoute } from './open-workspace'
/**
 * Local types
 */
/** Which surface the body shows; no tabs, one scroll */
type Page = 'glance' | 'receive' | 'give'
/**
 * Constants
 */
const { sendMessage } = walletMessaging
/** Height of the popup window, in pixels */
const windowHeight = shallowRef('')
/** Width of the popup window, in pixels */
const windowWidth = shallowRef('')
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
/** Which surface the body shows */
const activePage = shallowRef<Page>('glance')
/** Whether an upgraded v1 wallet opens on the migration gate */
const showMigration = shallowRef(false)
/** The read-only v1 values the migration gate summarizes */
const migrationSummary = shallowRef<MigrationSummary>({
  address: '',
  totalBalance: '0',
  registered: false,
})
/** Whether the first run opens on the onboarding flow */
const showOnboarding = shallowRef(false)
/** The step onboarding opens on; the migration failure import path uses import */
const onboardingStartStep = shallowRef<OnboardingStep>('welcome')
/** The configured vote price, in XPI, for the footer price line */
const votePrice = shallowRef('100')
/**
 * View computed properties
 */
/** This is true to indicate that all required runtime values have been initialized */
const initialized = computed(
  () =>
    Boolean(walletAddress.value) && Boolean(walletScriptPayload.value),
)
/** The wallet holds no Lotus: the footer swaps its primary action */
const walletEmpty = computed(() => isWalletEmpty(walletBalance.value.total))
/** The balance watcher stays alive exactly as long as the popup document */
const unwatchBalance = walletStore.balanceStorageItem.watch(
  newValue => (walletBalance.value = newValue as WalletBalance),
)
/**
 * Vue lifecycle hooks
 */
onBeforeUnmount(() => {
  unwatchBalance()
})
onMounted(() => {
  browser.extension.getViews().map(view => {
    // @wxt-dev/browser types getViews() as a narrow Window without the DOM
    // members this sizing logic reads, so view the window through its DOM shape
    const domView = view as unknown as {
      navigator: { userAgent: string }
      innerHeight?: number
      innerWidth?: number
    }
    const isMobile = domView.navigator.userAgent.match('Mobile')
    if (isMobile) {
      windowHeight.value = `${domView.innerHeight!}px`
      windowWidth.value = `${domView.innerWidth!}px`
    } else {
      windowHeight.value = '600px'
      windowWidth.value = '380px'
    }
  })
  startSurface()
})
onMounted(async () => {
  // the footer price line reads the configured vote amount, in XPI
  const setting = await settingsStore.voteAmountStorageItem.getValue()
  votePrice.value = Number(setting?.value ?? '100').toLocaleString('en-US', {
    maximumFractionDigits: 6,
  })
})
/**
 * Functions
 */
/**
 * Decide which surface the popup opens on: an upgraded v1 wallet (seed
 * phrase present, migration marker absent) opens on the migration gate
 * before anything else; a migrated wallet with a seed goes straight to
 * the glance (its backup reminder covers an unconfirmed backup); a first
 * run enters the onboarding flow and no wallet is generated behind the
 * user's back.
 */
async function startSurface(): Promise<void> {
  const [hasSeedPhrase, migrationCompleted] = await Promise.all([
    walletStore.hasSeedPhrase(),
    migrationStore.getCompleted(),
  ])
  const surface = resolveStartSurface(hasSeedPhrase, migrationCompleted)
  if (surface === 'migration') {
    migrationSummary.value = await migrationStore.getSummary()
    showMigration.value = true
    return
  }
  if (surface === 'onboarding') {
    showOnboarding.value = true
    return
  }
  await initialize()
}
/**
 * Applies the provided wallet state to the Vue refs for runtime operation.
 * Restoring a seed phrase re-runs this with the new phrase. Consolidation
 * is user-invoked from the workspace settings (the popup carries no
 * settings affordance in v2; DEV-631 owns the workspace settings page).
 * Initialization never defragments the wallet.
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
/**
 * Initializes the wallet by either using the provided seed phrase or loading
 * the stored one. The onboarding flow initializes from its own phrase, so a
 * first run never reaches the automatic generation the base carried.
 * @param seedPhrase The optional seed phrase to use for wallet setup
 */
async function getWalletState(
  seedPhrase?: string,
): Promise<UIWalletState | undefined> {
  // use the provided seed phrase to generate new walletState
  if (seedPhrase) {
    return await sendMessage('popup:initializeWallet', seedPhrase)
  }
  // load and return existing walletState; the background answers undefined
  // while its wallet manager has no runtime (its init failed at startup)
  return await sendMessage('popup:loadWalletState', undefined)
}
/**
 * The migration gate finished: clear it and open the glance directly.
 * The marker was already written by the gate; the wallet is loaded from
 * the v1 keys in place, never re-initialized from a phrase, and the
 * backup flag stays false so the glance's reminder nudges.
 */
async function completeMigration(): Promise<void> {
  showMigration.value = false
  await initialize()
}
/**
 * The migration failed and the user chose the recovery phrase path:
 * leave the gate and open the import step directly. The v1 keys were
 * never touched, so that path stays available.
 */
function startMigrationImport(): void {
  showMigration.value = false
  onboardingStartStep.value = 'import'
  showOnboarding.value = true
}
/**
 * The onboarding flow finished: swap to the glance surface and load the
 * wallet the flow just created.
 */
async function completeOnboarding(): Promise<void> {
  showOnboarding.value = false
  await initialize()
}
/** A failed open must not surface as an unhandled rejection in the popup */
function openWorkspaceFromPopup(route: WorkspaceRoute = 'default'): void {
  openWorkspace(route).catch(e =>
    console.error('failed to open the workspace panel', e),
  )
}
</script>

<template>
  <LApp class="popup-container w-full h-full">
    <Migration
      v-if="showMigration"
      :summary="migrationSummary"
      @complete="completeMigration"
      @import="startMigrationImport"
    />
    <Onboarding
      v-else-if="showOnboarding"
      :initial-step="onboardingStartStep"
      @complete="completeOnboarding"
    />
    <template v-else>
      <GlanceHeader :total-balance="walletBalance.total" />
      <main class="hidden-scrollbar min-h-0 grow overflow-y-auto px-3 py-3">
        <LoadingSpinnerMessage v-if="!initialized" :message="loadingMessage" />
        <template v-else>
          <Glance
            v-if="activePage === 'glance'"
            :address="walletAddress"
            :balance="walletBalance"
            :script-payload="walletScriptPayload"
            @receive="activePage = 'receive'"
            @give="activePage = 'give'"
          />
          <template v-else>
            <ReceivePage
              v-if="activePage === 'receive'"
              :address="walletAddress"
              @back="activePage = 'glance'"
            />
            <GivePage
              v-else
              :address="walletAddress"
              :spendable-balance="walletBalance.spendable"
              @back="activePage = 'glance'"
              @receive="activePage = 'receive'"
            />
          </template>
        </template>
      </main>
      <footer v-if="initialized && activePage === 'glance'" class="shrink-0">
        <GlanceFooter
          :empty="walletEmpty"
          :price="votePrice"
          @receive="activePage = 'receive'"
          @give="activePage = 'give'"
          @open-workspace="openWorkspaceFromPopup"
        />
      </footer>
    </template>
  </LApp>
</template>

<style lang="css">
.popup-container {
  /* the shell's children (header, main, footer, the onboarding flow)
     position themselves as flex items of this fixed-size column */
  display: flex;
  flex-direction: column;
  min-width: v-bind(windowWidth);
  max-width: v-bind(windowWidth);
  min-height: v-bind(windowHeight);
  max-height: v-bind(windowHeight);
  overflow: hidden;
}

.hidden-scrollbar {
  scrollbar-width: none;
}

.hidden-scrollbar::-webkit-scrollbar {
  display: none;
}
</style>
