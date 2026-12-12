<!--
 * Copyright 2025 The Lotusia Stewardship
 * Github: https://github.com/LotusiaStewardship
 * License: MIT
 -->
<script setup lang="ts">
/** Vue components */
import { LLink, LPageHeader } from '@lotusia/ui'
import LoadingSpinnerMessage from '@/components/LoadingSpinnerMessage.vue'
/** Modules and types */
import type { Setting, SettingName } from '@/entrypoints/background/stores/settings'
import { settingsStore, DefaultExtensionSettings } from '@/entrypoints/background/stores/settings'
import { storage } from 'wxt/utils/storage'
import { walletMessaging } from '@/entrypoints/background/messaging'
import { WalletBuilder } from '@/entrypoints/background/modules/wallet'
import { deserialize } from '@/utils/functions'
import {
  DEFAULT_EXPLORER_URL,
  WALLET_BIP39_MIN_WORDS,
  WALLET_BIP39_MAX_WORDS,
} from '@/utils/constants'
/**
 * Constants
 */
/** Positive vote ratio options, in percentage points */
const RATIO_OPTIONS = [50, 60, 70, 80, 90]
/**
 * Vue emits
 */
const emit = defineEmits<{
  'restore-seed-phrase': [string]
}>()
/**
 * Vue refs
 */
/** Loading message */
const loadingMessage = shallowRef('Loading settings...')
// Wallet reactive properties
const existingSeedPhrase = shallowRef('')
const restoreSeedPhrase = shallowRef('')
const overwriteSeedPhrase = shallowRef(false)
// Settings reactive properties
const voteAmount = shallowRef<string>('')
const autoBlurPosts = shallowRef<boolean | undefined>()
const autoHideProfiles = shallowRef<boolean | undefined>()
const autoHideThreshold = shallowRef<string>('')
const autoHidePositiveVoteToggle = shallowRef<boolean | undefined>()
const autoHidePositiveVoteThreshold = shallowRef<number>(RATIO_OPTIONS[0]!)
const autoHideIfDownvoted = shallowRef<boolean | undefined>()
const voteAmountError = shallowRef('')
// Visual feedback indicators for saved settings, keyed by setting name
const savedIndicators = ref<Record<string, boolean>>({})
// Consolidation affordance (DEV-559 decision: user-invoked, no auto-trigger)
const utxoCount = shallowRef<number | null>(null)
const consolidating = shallowRef(false)
const consolidateTxids = ref<string[]>([])
const consolidateMessage = shallowRef('')
/**
 * Vue computed properties
 */
const isRestoreFormDataValid = computed(() => {
  return isRestoreSeedPhraseValid.value && overwriteSeedPhrase.value
})
const isRestoreSeedPhraseValid = computed(() => validateSeedPhrase(restoreSeedPhrase.value))
const initialized = computed(() =>
  voteAmount.value !== '' &&
  autoBlurPosts.value !== undefined &&
  autoHideProfiles.value !== undefined &&
  autoHideThreshold.value !== '' &&
  autoHidePositiveVoteToggle.value !== undefined &&
  autoHidePositiveVoteThreshold.value !== undefined &&
  autoHideIfDownvoted.value !== undefined
)
/**
 * Functions
 */
/**
 * Shows a saved indicator for a specific setting
 * @param name - The name of the saved setting
 */
function showSavedIndicator(name: SettingName) {
  savedIndicators.value[name] = true
  setTimeout(() => {
    savedIndicators.value[name] = false
  }, 500)
}
/**
 * Resolve the storage item a setting name persists through
 * @param name - The setting name
 */
function storageItemFor(name: SettingName) {
  switch (name) {
    case 'voteAmount':
      return settingsStore.voteAmountStorageItem
    case 'autoBlurPosts':
      return settingsStore.autoBlurPostsStorageItem
    case 'autoHideProfiles':
      return settingsStore.autoHideProfilesStorageItem
    case 'autoHideThreshold':
      return settingsStore.autoHideThresholdStorageItem
    case 'autoHidePositiveVoteToggle':
      return settingsStore.autoHidePositiveVoteToggleStorageItem
    case 'autoHidePositiveVoteThreshold':
      return settingsStore.autoHidePositiveVoteThresholdStorageItem
    case 'autoHideIfDownvoted':
      return settingsStore.autoHideIfDownvotedStorageItem
  }
}
/**
 * Persist one setting, carrying the template's type and subSettings so the
 * stored shape stays what the content script watches
 * @param name - The setting name
 * @param value - The value to store
 */
async function saveSetting(name: SettingName, value: string) {
  const template = DefaultExtensionSettings[name]
  const setting: Setting = {
    name,
    type: template.type,
    value,
    subSettings: template.subSettings,
  }
  await storageItemFor(name)!.setValue(setting)
}
/**
 * Toggles the display of the existing wallet seed phrase.
 * If the seed phrase is currently shown, it hides it.
 * If hidden, it fetches and displays the seed phrase from the background script.
 */
async function toggleExistingSeedPhrase() {
  existingSeedPhrase.value = existingSeedPhrase.value.length > 0
    ? ''
    : await walletMessaging.sendMessage('popup:loadSeedPhrase', undefined)
}
/**
 * Handles the restoration of the wallet seed phrase.
 * If the seed phrase is valid, it is handed to the ancestor component
 * which rebuilds the wallet from it.
 */
async function handleRestoreSeedPhrase() {
  if (isRestoreSeedPhraseValid.value) {
    // send seed phrase to ancestor component for processing
    emit('restore-seed-phrase', restoreSeedPhrase.value.trim())
    // reset form
    restoreSeedPhrase.value = ''
    overwriteSeedPhrase.value = false
  }
}
/**
 * Validates user-provided seed phrase is a valid BIP39 mnemonic within
 * the supported word count
 * @param seedPhrase
 */
function validateSeedPhrase(seedPhrase: string) {
  const length = seedPhrase.split(' ').length
  try {
    return (
      WalletBuilder.isValidSeedPhrase(seedPhrase) &&
      length >= WALLET_BIP39_MIN_WORDS &&
      length <= WALLET_BIP39_MAX_WORDS
    )
  } catch (e) {
    console.warn(e)
    return false
  }
}
/**
 * Validates vote amount is at least 1 XPI
 * @param amount - The vote amount in XPI
 * @returns true if valid, false otherwise
 */
function validateVoteAmount(amount: string): boolean {
  const numAmount = parseFloat(amount)
  return !isNaN(numAmount) && numAmount >= 1
}
/**
 * Load settings from storage
 */
async function loadSettings() {
  try {
    const voteAmountSetting = await settingsStore.voteAmountStorageItem.getValue()
    const autoBlurPostsSetting = await settingsStore.autoBlurPostsStorageItem.getValue()
    const autoHideProfilesSetting = await settingsStore.autoHideProfilesStorageItem.getValue()
    const autoHideThresholdSetting = await settingsStore.autoHideThresholdStorageItem.getValue()
    const autoHidePositiveVoteToggleSetting = await settingsStore.autoHidePositiveVoteToggleStorageItem.getValue()
    const autoHidePositiveVoteThresholdSetting = await settingsStore.autoHidePositiveVoteThresholdStorageItem.getValue()
    const autoHideIfDownvotedSetting = await settingsStore.autoHideIfDownvotedStorageItem.getValue()

    voteAmount.value = voteAmountSetting.value
    autoBlurPosts.value = autoBlurPostsSetting.value === 'true'
    autoHideProfiles.value = autoHideProfilesSetting.value === 'true'
    autoHideThreshold.value = autoHideThresholdSetting.value
    autoHidePositiveVoteToggle.value = autoHidePositiveVoteToggleSetting.value === 'true'
    autoHidePositiveVoteThreshold.value = parseInt(autoHidePositiveVoteThresholdSetting.value)
    autoHideIfDownvoted.value = autoHideIfDownvotedSetting.value === 'true'
  } catch (error) {
    console.error('Failed to load settings:', error)
  }
}
/**
 * Save vote amount setting
 */
async function saveVoteAmount() {
  // Clear previous error
  voteAmountError.value = ''

  // Validate vote amount
  if (!validateVoteAmount(voteAmount.value ?? '')) {
    voteAmountError.value = 'Vote amount must be at least 1 XPI'
    return
  }

  try {
    await saveSetting('voteAmount', voteAmount.value)
    showSavedIndicator('voteAmount')
  } catch (error) {
    console.error('Failed to save vote amount:', error)
    voteAmountError.value = 'Failed to save vote amount'
  }
}
/**
 * Save a boolean toggle setting
 * @param name - The setting name
 * @param value - The boolean value to store
 */
async function saveToggle(name: SettingName, value: boolean | undefined) {
  if (value === undefined) {
    value = DefaultExtensionSettings[name].value === 'true'
  }
  try {
    await saveSetting(name, value.toString())
    showSavedIndicator(name)
  } catch (error) {
    console.error(`Failed to save ${name}:`, error)
  }
}
/**
 * Save auto hide threshold setting
 */
async function saveAutoHideThreshold() {
  if (autoHideThreshold.value === '') {
    autoHideThreshold.value = DefaultExtensionSettings.autoHideThreshold.value
  }
  try {
    await saveSetting('autoHideThreshold', autoHideThreshold.value)
    showSavedIndicator('autoHideThreshold')
  } catch (error) {
    console.error('Failed to save auto hide threshold:', error)
  }
}
/**
 * Save the positive vote ratio threshold from the select control
 */
async function saveAutoHidePositiveVoteThreshold() {
  try {
    await saveSetting(
      'autoHidePositiveVoteThreshold',
      autoHidePositiveVoteThreshold.value.toString(),
    )
    showSavedIndicator('autoHidePositiveVoteThreshold')
  } catch (error) {
    console.error('Failed to save positive vote ratio threshold:', error)
  }
}
/**
 * Refresh the UTXO count the consolidation affordance reports
 */
async function refreshUtxoCount() {
  try {
    const raw = (await storage.getItem('local:wallet:utxos')) as string | null
    utxoCount.value = raw ? deserialize(raw).size : 0
  } catch (e) {
    console.error('Failed to read the UTXO cache:', e)
    utxoCount.value = null
  }
}
/**
 * Consolidate the wallet's UTXO set; user-invoked (DEV-559 decision: the
 * wallet keeps no automatic consolidation trigger)
 */
async function consolidateWallet() {
  consolidating.value = true
  consolidateMessage.value = ''
  try {
    const txids = await walletMessaging.sendMessage(
      'popup:defragWallet',
      undefined,
    )
    consolidateTxids.value = txids
    consolidateMessage.value = txids.length === 0
      ? 'No low-value UTXOs needed consolidating.'
      : ''
  } catch (e) {
    console.error('Failed to consolidate the wallet:', e)
    consolidateMessage.value = 'Consolidation failed; try again.'
  }
  consolidating.value = false
  await refreshUtxoCount()
}
/**
 * Vue lifecycle hooks
 */
onMounted(() => {
  loadSettings()
  refreshUtxoCount()
})
</script>
<template>
  <div class="py-2 px-6">
    <!-- Extension Settings Section -->
    <LPageHeader>
      <template #title>
        <h4>Settings</h4>
      </template>
      <template #description>
        Customize your Lotusia experience and manage your Lotus wallet
      </template>
    </LPageHeader>

    <LoadingSpinnerMessage v-if="!initialized" :message="loadingMessage" />
    <template v-else>
      <!-- Lotusia Reputation Section -->
      <div class="mb-4">
        <h5 class="text-lg font-semibold text-content mb-2">Social Media</h5>
        <hr class="border-border mb-2">

        <!-- Vote Amount Setting -->
        <div class="py-2">
          <div class="flex items-center gap-2 mb-2">
            <label class="text-sm font-medium text-content">Vote Amount (XPI)</label>
            <!-- Saved indicator -->
            <span v-if="savedIndicators['voteAmount']"
              class="saved-indicator text-xs text-success font-medium">Saved</span>
          </div>
          <input id="vote-amount" v-model="voteAmount" type="number" min="1" step="1"
            placeholder="Enter vote amount in XPI" @blur="saveVoteAmount"
            class="w-full rounded-lg border border-border-strong bg-surface px-3 py-1.5 text-sm text-content" />
          <p class="text-xs text-content-muted">
            How much Lotus do you want to burn with each vote? (Default: 100 XPI)
          </p>
          <p v-show="voteAmountError" class="text-danger">
            {{ voteAmountError }}
          </p>
        </div>

        <!-- Auto Blur Posts Setting -->
        <div class="py-2">
          <div class="flex items-center justify-between">
            <div class="pr-4">
              <div class="flex items-center gap-2 mb-1">
                <label class="text-sm font-medium text-content">Blur Low-Value Content</label>
                <!-- Saved indicator -->
                <span v-if="savedIndicators['autoBlurPosts']"
                  class="saved-indicator text-xs text-success font-medium">Saved</span>
              </div>
              <p class="text-content-muted">
                If enabled, will blur content that is ranked below 0 XPI (Default: On)
              </p>
            </div>
            <input type="checkbox" v-model="autoBlurPosts" @change="saveToggle('autoBlurPosts', autoBlurPosts)"
              class="h-4 w-4 accent-primary" />
          </div>
        </div>

        <!-- Auto Hide Profiles Setting -->
        <div class="py-2">
          <div class="flex items-center justify-between">
            <div class="pr-4">
              <div class="flex items-center gap-2 mb-1">
                <label class="text-sm font-medium text-content">Hide Low-Value Creators</label>
                <!-- Saved indicator -->
                <span v-if="savedIndicators['autoHideProfiles']"
                  class="saved-indicator text-xs text-success font-medium">Saved</span>
              </div>
              <p class="text-content-muted">
                If enabled, content from creators will automatically be hidden if their reputation is below the
                specified threshold (Default: On)
              </p>
            </div>
            <input type="checkbox" v-model="autoHideProfiles" @change="saveToggle('autoHideProfiles', autoHideProfiles)"
              class="h-4 w-4 accent-primary" />
          </div>
        </div>

        <!-- Auto Hide Threshold Setting (only shown when auto hide profiles is enabled) -->
        <div class="py-2 border-l border-border" v-show="autoHideProfiles">
          <div class="pl-3">
            <div class="flex items-center gap-2 mb-1">
              <label class="text-sm font-medium text-content">Rank Threshold (XPI)</label>
              <!-- Saved indicator -->
              <span v-if="savedIndicators['autoHideThreshold']"
                class="saved-indicator text-xs text-success font-medium">Saved</span>
            </div>
            <input id="auto-hide-threshold" v-model="autoHideThreshold" type="number"
              placeholder="Enter threshold amount in XPI" @blur="saveAutoHideThreshold"
              class="w-full rounded-lg border border-border-strong bg-surface px-3 py-1.5 text-sm text-content" />
            <p class="text-xs text-content-muted">
              Creators will be considered low-value if their XPI ranking is below this threshold (Default:
              -5,000 XPI)
            </p>
          </div>
        </div>

        <!-- Positive Vote Ratio Setting (only shown when auto hide profiles is enabled) -->
        <div class="py-2 border-l border-border" v-show="autoHideProfiles">
          <div class="pl-3">
            <div class="flex items-center justify-between">

              <div class="pr-4 pb-2">
                <div class="flex items-center gap-2 mb-1">
                  <label class="text-sm font-medium text-content">Positive Vote Ratio Check</label>
                  <!-- Saved indicator -->
                  <span v-if="savedIndicators['autoHidePositiveVoteToggle']"
                    class="saved-indicator text-xs text-success font-medium">Saved</span>
                </div>
                <p class="text-xs text-content-muted">
                  If enabled, a creator whose ranking is above the threshold is only hidden when their positive
                  vote ratio is also below the selected percentage (Default: On)
                </p>
              </div>
              <input type="checkbox" v-model="autoHidePositiveVoteToggle"
                @change="saveToggle('autoHidePositiveVoteToggle', autoHidePositiveVoteToggle)"
                class="h-4 w-4 accent-primary" />
            </div>
            <div class="py-2 flex items-center gap-2" :class="{ 'opacity-50': !autoHidePositiveVoteToggle }">
              <label for="auto-hide-ratio" class="text-sm font-medium text-content">Positive Vote Ratio</label>
              <select id="auto-hide-ratio" v-model.number="autoHidePositiveVoteThreshold" :disabled="!autoHidePositiveVoteToggle"
                @change="saveAutoHidePositiveVoteThreshold"
                class="rounded-lg border border-border-strong bg-surface px-2 py-1 text-sm text-content disabled:pointer-events-none">
                <option v-for="threshold in RATIO_OPTIONS" :key="threshold" :value="threshold">{{ threshold }}%</option>
              </select>
              <!-- Saved indicator -->
              <span v-if="savedIndicators['autoHidePositiveVoteThreshold']"
                class="saved-indicator text-xs text-success font-medium">Saved</span>
            </div>
          </div>
        </div>

        <!-- Auto Hide If Downvoted Setting (only shown when auto hide profiles is enabled) -->
        <div class="py-2 border-l border-border" v-show="autoHideProfiles">
          <div class="pl-3">
            <div class="flex items-center justify-between">
              <div class="pr-4">
                <div class="flex items-center gap-2 mb-1">
                  <label class="text-sm font-medium text-content">Only Hide if We
                    Downvoted</label>
                  <!-- Saved indicator -->
                  <span v-if="savedIndicators['autoHideIfDownvoted']"
                    class="saved-indicator text-xs text-success font-medium">Saved</span>
                </div>
                <p class="text-content-muted">
                  Low-value creators will only be hidden if we have downvoted them with this Lotus wallet
                </p>
              </div>
              <input type="checkbox" v-model="autoHideIfDownvoted"
                @change="saveToggle('autoHideIfDownvoted', autoHideIfDownvoted)" class="h-4 w-4 accent-primary" />
            </div>
          </div>
        </div>
      </div>

      <!-- Wallet Management Section -->
      <div class="mb-4">
        <h5 class="text-lg font-semibold text-content mb-2">Wallet Management</h5>
        <hr class="border-border mb-2">

        <!-- Wallet Section -->
        <div class="py-2">
          <label for="existing-seed-phrase" class="block text-sm font-medium text-content">Reveal / Hide Seed
            Phrase</label>
          <textarea id="existing-seed-phrase" :rows="2" placeholder="" v-model="existingSeedPhrase" readonly
            class="w-full rounded-lg border border-border-strong bg-surface px-3 py-1.5 text-sm text-content"></textarea>
          <p class="text-danger">IMPORTANT: This seed phrase is your Lotus wallet. YOU CANNOT
            RECOVER
            IT IF YOU LOSE IT. Keep it safe; memorize it. DO NOT share
            with anyone you would not trust with your bank account.
          </p>
        </div>
        <div class="py-2">
          <button type="button" @click="toggleExistingSeedPhrase"
            class="rounded-lg border border-border-strong px-3 py-1.5 text-sm font-medium text-primary-text transition-colors hover:bg-surface-sunken">
            {{
              existingSeedPhrase ? 'Hide seed phrase' : 'Reveal seed phrase'
            }}
          </button>
        </div>
        <div class="py-2">
          <label for="restore-seed-phrase" class="block text-sm font-medium text-content">Restore Lotus Wallet</label>
          <textarea id="restore-seed-phrase" :rows="2"
            placeholder="Input your seed phrase here and click Restore Wallet" v-model="restoreSeedPhrase"
            class="w-full rounded-lg border border-border-strong bg-surface px-3 py-1.5 text-sm text-content"></textarea>
        </div>
        <div class="py-2 flex justify-between items-center gap-2">
          <button type="button" :disabled="!isRestoreFormDataValid" @click="handleRestoreSeedPhrase"
            class="rounded-lg border border-border-strong px-3 py-1.5 text-sm font-medium text-primary-text transition-colors hover:bg-surface-sunken disabled:pointer-events-none disabled:opacity-50">Restore&nbsp;Wallet</button>
          <div class="flex items-center gap-2" v-show="isRestoreSeedPhraseValid">
            <input type="checkbox" id="overwrite-seed-phrase" v-model="overwriteSeedPhrase" />
            <label for="overwrite-seed-phrase" class="text-danger">WARNING: This will
              overwrite your existing wallet. Proceed?</label>
          </div>
        </div>
      </div>

      <!-- Wallet Maintenance Section -->
      <div class="mb-4">
        <h5 class="text-lg font-semibold text-content mb-2">Wallet Maintenance</h5>
        <hr class="border-border mb-2">

        <!-- Consolidation affordance: user-invoked (DEV-559 decision; the wallet
             keeps no automatic consolidation trigger) -->
        <div class="py-2">
          <div class="flex items-center gap-2 mb-2">
            <label class="text-sm font-medium text-content">Consolidate Wallet</label>
          </div>
          <p class="text-sm text-content-muted">
            Consolidation merges your wallet's low-value UTXOs (at or below 100 XPI each) into
            larger ones, one transaction per 600 inputs. Run it if your wallet has accumulated
            many small deposits.
          </p>
          <p v-if="utxoCount !== null" class="text-sm text-content-muted mt-1">
            This wallet currently holds {{ utxoCount }} {{ utxoCount === 1 ? 'UTXO' : 'UTXOs' }}.
          </p>
          <div class="py-2">
            <button type="button" :disabled="consolidating" @click="consolidateWallet"
              class="rounded-lg border border-border-strong px-3 py-1.5 text-sm font-medium text-primary-text transition-colors hover:bg-surface-sunken disabled:pointer-events-none disabled:opacity-50">
              {{ consolidating ? 'Consolidating...' : 'Consolidate wallet' }}
            </button>
          </div>
          <LoadingSpinnerMessage v-show="consolidating" message="Consolidating..." />
          <p v-if="consolidateMessage" class="text-sm text-content-muted" role="status">{{ consolidateMessage }}</p>
          <div v-if="consolidateTxids.length > 0" class="text-sm text-content">
            <p>Consolidated in:</p>
            <ul class="list-disc pl-6">
              <li v-for="txid in consolidateTxids" :key="txid">
                <LLink :href="DEFAULT_EXPLORER_URL + '/tx/' + txid" external>{{ txid }}</LLink>
              </li>
            </ul>
          </div>
        </div>
      </div>

    </template>
  </div>
</template>
<style lang="css">
.saved-indicator {
  display: inline-block !important;
  animation: fadeInOut 500ms ease-in-out;
}

@keyframes fadeInOut {
  0% {
    opacity: 1;
  }

  80% {
    opacity: 1;
  }

  100% {
    opacity: 0;
  }
}
</style>
