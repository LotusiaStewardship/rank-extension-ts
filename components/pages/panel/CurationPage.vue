<script setup lang="ts">
/**
 * The Curation page (DEV-631, DEV-644): the rules that decide what this
 * browser blurs. The vote amount with its presets, the blur and hide
 * switches, the hide sub-fields (rank threshold with its XPI unit and
 * sign, and only-hide-if-flagged), the positive-vote exemption switch,
 * and the ratio sub-field that follows it. Every save flashes the group
 * head's Saved indicator, announced politely.
 */
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import type { Ref } from 'vue'
/** Vue components */
import { LBadge, LInlineNotice } from '@lotusia/ui'
/** Types */
import type { Setting, SettingName } from '@/entrypoints/background/stores/settings'
/** Modules */
import { settingsStore, DefaultExtensionSettings } from '@/entrypoints/background/stores/settings'
import { isValidRatioPercent, isValidThresholdXPI, isValidVoteAmountXPI } from '@/components/settings/panel-validation'
/**
 * Constants
 */
/** The vote amount presets, in XPI */
const PRESETS = [10, 100, 500]
/** How long the Saved indicator stands, in milliseconds */
const SAVED_FLASH_MS = 1500
/**
 * Vue refs
 */
/** The settings as loaded; the page renders only once they are in */
const loaded = shallowRef(false)
const voteAmount = shallowRef('')
const autoBlurPosts = shallowRef(false)
const autoHideProfiles = shallowRef(false)
const autoHideThreshold = shallowRef('')
const positiveVoteRatio = shallowRef(50)
/** The positive-vote exemption switch; the ratio sub-field follows it */
const autoHidePositiveVoteToggle = shallowRef(true)
const autoHideIfDownvoted = shallowRef(true)
/** The shell's hash-routed focus request, if any */
const panelFocus = inject<Ref<'vote-amount' | null>>('panel-focus', ref(null))
/** The custom amount input the deep link focuses */
const voteAmountInput = ref<HTMLInputElement | null>(null)
/** The vote amount field's validation line */
const voteAmountError = shallowRef('')
/** The two groups' Saved flashes */
const savedVoteAmount = shallowRef(false)
const savedCuration = shallowRef(false)
/** The flash timers, cleared before the panel document unmounts */
let voteAmountFlashTimer: number | undefined
let curationFlashTimer: number | undefined
/**
 * View computed properties
 */
/** A preset stands pressed when it equals the current amount */
const pressedPreset = computed(() =>
  PRESETS.find(preset => preset.toString() === voteAmount.value.trim()),
)
/** The sign-flip notice stands while the typed threshold is valid and positive */
const showThresholdSignNotice = computed(() => {
  const raw = autoHideThreshold.value
  return isValidThresholdXPI(raw) && Number(raw) > 0
})
/**
 * Vue lifecycle hooks
 */
onMounted(async () => {
  await loadSettings()
  loaded.value = true
})
watch([panelFocus, loaded], async ([focus, isLoaded]) => {
  if (focus !== 'vote-amount' || !isLoaded) {
    return
  }
  await nextTick()
  voteAmountInput.value?.focus()
})
onBeforeUnmount(() => {
  window.clearTimeout(voteAmountFlashTimer)
  window.clearTimeout(curationFlashTimer)
})
/**
 * Functions
 */
/**
 * Load the curation settings from their storage items; a failure leaves
 * the defaults the stores carry.
 */
async function loadSettings(): Promise<void> {
  try {
    const [
      voteAmountSetting,
      blurSetting,
      hideSetting,
      thresholdSetting,
      ratioSetting,
      positiveVoteSetting,
      downvotedSetting,
    ] = await Promise.all([
      settingsStore.voteAmountStorageItem.getValue(),
      settingsStore.autoBlurPostsStorageItem.getValue(),
      settingsStore.autoHideProfilesStorageItem.getValue(),
      settingsStore.autoHideThresholdStorageItem.getValue(),
      settingsStore.autoHidePositiveVoteThresholdStorageItem.getValue(),
      settingsStore.autoHidePositiveVoteToggleStorageItem.getValue(),
      settingsStore.autoHideIfDownvotedStorageItem.getValue(),
    ])
    voteAmount.value = voteAmountSetting?.value ?? '100'
    autoBlurPosts.value = blurSetting?.value === 'true'
    autoHideProfiles.value = hideSetting?.value === 'true'
    autoHideThreshold.value = thresholdSetting?.value ?? '-5000'
    positiveVoteRatio.value = parseInt(ratioSetting?.value ?? '', 10) || 0
    autoHidePositiveVoteToggle.value = positiveVoteSetting?.value === 'true'
    autoHideIfDownvoted.value = downvotedSetting?.value === 'true'
  } catch (e) {
    console.error('curation: failed to load the settings', e)
  }
}
/**
 * Persist one setting, carrying the template's type and subSettings so the
 * stored shape stays what the content script watches.
 * @param name - The setting name
 * @param value - The value to store
 */
async function saveSetting(name: SettingName, value: string): Promise<void> {
  const template = DefaultExtensionSettings[name]
  const setting: Setting = {
    name,
    type: template.type,
    value,
    subSettings: template.subSettings,
  }
  await itemFor(name)!.setValue(setting)
}
/**
 * Resolve the storage item a setting name persists through.
 * @param name - The setting name
 */
function itemFor(name: SettingName) {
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
 * Flash a group's Saved indicator for the flash duration. Clearing the
 * group's standing timer first keeps rapid saves from swallowing a flash.
 * @param which - The group whose indicator flashes
 */
function flashSaved(which: 'vote-amount' | 'curation'): void {
  if (which === 'vote-amount') {
    window.clearTimeout(voteAmountFlashTimer)
    savedVoteAmount.value = true
    voteAmountFlashTimer = window.setTimeout(() => {
      savedVoteAmount.value = false
    }, SAVED_FLASH_MS)
    return
  }
  window.clearTimeout(curationFlashTimer)
  savedCuration.value = true
  curationFlashTimer = window.setTimeout(() => {
    savedCuration.value = false
  }, SAVED_FLASH_MS)
}
/**
 * Save the vote amount after validation; an invalid amount shows its line
 * and saves nothing.
 */
async function saveVoteAmount(): Promise<void> {
  voteAmountError.value = ''
  if (!isValidVoteAmountXPI(voteAmount.value)) {
    voteAmountError.value = 'Set at least 1 XPI.'
    return
  }
  try {
    await saveSetting('voteAmount', voteAmount.value.trim())
    flashSaved('vote-amount')
  } catch (e) {
    console.error('curation: failed to save the vote amount', e)
    voteAmountError.value = 'The vote amount did not save; try again.'
  }
}
/**
 * Apply a preset: set the field and save it at once.
 * @param preset - The preset amount, in XPI
 */
async function applyPreset(preset: number): Promise<void> {
  voteAmount.value = preset.toString()
  voteAmountError.value = ''
  await saveVoteAmount()
}
/**
 * Save a boolean switch.
 * @param name - The setting name
 * @param value - The switch's new value
 */
async function saveToggle(name: SettingName, value: boolean): Promise<void> {
  try {
    await saveSetting(name, value.toString())
    flashSaved('curation')
  } catch (e) {
    console.error(`curation: failed to save ${name}`, e)
  }
}
/**
 * Save the rank threshold after validation; an empty field falls back to
 * the default threshold.
 */
async function saveThreshold(): Promise<void> {
  if (autoHideThreshold.value.trim() === '') {
    autoHideThreshold.value = DefaultExtensionSettings.autoHideThreshold.value
  }
  if (!isValidThresholdXPI(autoHideThreshold.value)) {
    return
  }
  try {
    await saveSetting('autoHideThreshold', autoHideThreshold.value.trim())
    flashSaved('curation')
  } catch (e) {
    console.error('curation: failed to save the rank threshold', e)
  }
}
/**
 * Save the positive vote ratio after clamping to a whole percent.
 */
async function saveRatio(): Promise<void> {
  if (!isValidRatioPercent(positiveVoteRatio.value.toString())) {
    return
  }
  try {
    await saveSetting(
      'autoHidePositiveVoteThreshold',
      positiveVoteRatio.value.toString(),
    )
    flashSaved('curation')
  } catch (e) {
    console.error('curation: failed to save the ratio', e)
  }
}
/**
 * Flip the blur switch and save it.
 */
async function toggleBlur(): Promise<void> {
  autoBlurPosts.value = !autoBlurPosts.value
  await saveToggle('autoBlurPosts', autoBlurPosts.value)
}
/**
 * Flip the hide switch and save it; the sub-fields follow this toggle.
 */
async function toggleHide(): Promise<void> {
  autoHideProfiles.value = !autoHideProfiles.value
  await saveToggle('autoHideProfiles', autoHideProfiles.value)
}
/**
 * Flip the only-if-flagged switch and save it.
 */
async function toggleOnlyFlagged(): Promise<void> {
  autoHideIfDownvoted.value = !autoHideIfDownvoted.value
  await saveToggle('autoHideIfDownvoted', autoHideIfDownvoted.value)
}
/**
 * Flip the positive-vote exemption switch and save it; the ratio
 * sub-field follows this toggle.
 */
async function togglePositiveVote(): Promise<void> {
  autoHidePositiveVoteToggle.value = !autoHidePositiveVoteToggle.value
  await saveToggle('autoHidePositiveVoteToggle', autoHidePositiveVoteToggle.value)
}
</script>
<!--
  Vue template
-->
<template>
  <div class="flex flex-col gap-[var(--density-section-gap)]">
    <header>
      <h1
        class="font-serif text-[26px] font-medium leading-[1.1] tracking-[-0.015em] text-content"
      >
        Curation
      </h1>
      <p class="text-sm text-content-muted">
        The rules that decide what this browser blurs.
      </p>
    </header>

    <template v-if="loaded">
      <section class="border-t border-border-strong pt-2">
        <div class="flex items-baseline justify-between gap-2">
          <h2
            class="m-0 font-mono text-[13px] font-medium leading-[1.3] tracking-[0.06em] text-content-subtle uppercase"
          >
            Vote amount
          </h2>
          <LBadge v-if="savedVoteAmount" tone="success" size="sm" aria-live="polite">
            Saved
          </LBadge>
        </div>
        <div class="mt-2 flex gap-1.5">
          <button
            v-for="preset in PRESETS"
            :key="preset"
            type="button"
            :aria-pressed="pressedPreset === preset"
            class="h-8 rounded-md border font-mono text-[13px] text-content transition-colors"
            :class="pressedPreset === preset
              ? 'border-content bg-content text-surface'
              : 'border-border-strong bg-surface-raised text-content hover:bg-surface-sunken'"
            @click="applyPreset(preset)"
          >
            {{ preset }}
          </button>
        </div>
        <label class="mt-2 block">
          <span class="mb-1 block text-xs text-content-muted">Custom amount</span>
          <span class="flex h-8 items-center gap-1.5 rounded-md border border-border-strong bg-surface-raised px-2">
            <input
              ref="voteAmountInput"
              v-model="voteAmount"
              type="text"
              inputmode="decimal"
              data-numeric
              class="min-w-0 flex-1 border-0 bg-transparent font-mono text-[13px] text-content outline-none"
              @blur="saveVoteAmount"
            />
            <span class="text-xs text-content-muted">XPI</span>
          </span>
        </label>
        <p v-if="voteAmountError" class="mt-1 text-xs text-danger" role="alert">
          {{ voteAmountError }}
        </p>
        <p class="mt-1 text-xs text-content-muted">
          Every Endorse or Flag burns this amount.
        </p>
      </section>

      <section class="border-t border-border-strong pt-2">
        <div class="flex items-baseline justify-between gap-2">
          <h2
            class="m-0 font-mono text-[13px] font-medium leading-[1.3] tracking-[0.06em] text-content-subtle uppercase"
          >
            Curation
          </h2>
          <LBadge v-if="savedCuration" tone="success" size="sm" aria-live="polite">
            Saved
          </LBadge>
        </div>

        <div class="mt-2 flex items-center justify-between gap-3 py-2">
          <div class="min-w-0">
            <p class="text-sm text-content">Blur low-value content</p>
            <p class="text-xs text-content-muted">
              Blurred posts stay clickable. Opening one does not reveal
              sentiment, and the label stays neutral.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            :aria-checked="autoBlurPosts"
            aria-label="Blur low-value content"
            class="relative h-5 w-[34px] shrink-0 rounded-full transition-colors"
            :class="autoBlurPosts ? 'bg-content' : 'bg-border-strong'"
            @click="toggleBlur"
          >
            <span
              class="absolute top-[3px] size-3.5 rounded-full bg-surface transition-[left]"
              :class="autoBlurPosts ? 'left-[17px]' : 'left-[3px]'"
              aria-hidden="true"
            ></span>
          </button>
        </div>

        <div class="flex items-center justify-between gap-3 py-2">
          <div class="min-w-0">
            <p class="text-sm text-content">Hide low-value creators</p>
            <p class="text-xs text-content-muted">
              Hides the post in place. The post stays in the thread, its
              contents are blanked, and a quiet card reading "Hidden by your
              settings" with a "Show post" control stands in its place. No
              vote controls appear on the hidden post.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            :aria-checked="autoHideProfiles"
            aria-label="Hide low-value creators"
            class="relative h-5 w-[34px] shrink-0 rounded-full transition-colors"
            :class="autoHideProfiles ? 'bg-content' : 'bg-border-strong'"
            @click="toggleHide"
          >
            <span
              class="absolute top-[3px] size-3.5 rounded-full bg-surface transition-[left]"
              :class="autoHideProfiles ? 'left-[17px]' : 'left-[3px]'"
              aria-hidden="true"
            ></span>
          </button>
        </div>

        <div v-if="autoHideProfiles" class="ml-3 border-l border-border pl-3" data-testid="hide-subfields">
          <div class="flex items-center justify-between gap-3 py-1.5">
            <p class="text-sm text-content">Rank threshold</p>
            <span class="flex h-7 w-28 items-center gap-1 rounded-md border border-border-strong bg-surface px-2">
              <input
                v-model="autoHideThreshold"
                type="text"
                inputmode="text"
                data-numeric
                aria-label="Rank threshold"
                class="min-w-0 flex-1 border-0 bg-transparent text-right font-mono text-[13px] text-content outline-none"
                @blur="saveThreshold"
              />
              <span class="text-xs text-content-muted">XPI</span>
            </span>
          </div>
          <p class="pb-1 text-xs text-content-muted">
            Hides creators ranked below this figure. Ranks can be negative,
            so a negative figure hides only creators with a negative rank:
            enter -5000 to hide creators ranked below -5000 XPI.
          </p>
          <LInlineNotice
            v-if="showThresholdSignNotice"
            class="mb-1"
            label="Threshold notice"
            eyebrow="Positive figure"
            tone="info"
            claim="A positive figure hides every creator ranked below it, including creators with a positive rank; the default -5000 XPI hides only creators ranked below -5000 XPI."
          />

          <div class="flex items-center justify-between gap-3 py-1.5">
            <p class="text-sm text-content">Only hide if we flagged</p>
            <button
              type="button"
              role="switch"
              :aria-checked="autoHideIfDownvoted"
              aria-label="Only hide if we flagged"
              class="relative h-5 w-[34px] shrink-0 rounded-full transition-colors"
              :class="autoHideIfDownvoted ? 'bg-content' : 'bg-border-strong'"
              @click="toggleOnlyFlagged"
            >
              <span
                class="absolute top-[3px] size-3.5 rounded-full bg-surface transition-[left]"
                :class="autoHideIfDownvoted ? 'left-[17px]' : 'left-[3px]'"
                aria-hidden="true"
              ></span>
            </button>
          </div>
        </div>

        <div class="flex items-center justify-between gap-3 py-2">
          <div class="min-w-0">
            <p class="text-sm text-content">Keep well-voted creators visible</p>
            <p class="text-xs text-content-muted">
              With the switch on, a creator above the rank threshold stays
              visible only if their positive ratio is at least the figure
              below, for example 50%. With the switch off, every creator
              above the rank threshold stays visible.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            :aria-checked="autoHidePositiveVoteToggle"
            aria-label="Keep well-voted creators visible"
            class="relative h-5 w-[34px] shrink-0 rounded-full transition-colors"
            :class="autoHidePositiveVoteToggle ? 'bg-content' : 'bg-border-strong'"
            @click="togglePositiveVote"
          >
            <span
              class="absolute top-[3px] size-3.5 rounded-full bg-surface transition-[left]"
              :class="autoHidePositiveVoteToggle ? 'left-[17px]' : 'left-[3px]'"
              aria-hidden="true"
            ></span>
          </button>
        </div>

        <div
          v-if="autoHidePositiveVoteToggle"
          class="ml-3 border-l border-border pl-3"
          data-testid="positive-vote-subfields"
        >
          <div class="flex items-center justify-between gap-3 py-1.5">
            <p class="text-sm text-content">Positive vote ratio</p>
            <span class="flex h-7 w-28 items-center gap-1 rounded-md border border-border-strong bg-surface px-2">
              <input
                v-model.number="positiveVoteRatio"
                type="number"
                min="0"
                max="100"
                data-numeric
                aria-label="Positive vote ratio"
                class="min-w-0 flex-1 border-0 bg-transparent text-right font-mono text-[13px] text-content outline-none"
                @blur="saveRatio"
              />
              <span class="text-xs text-content-muted">%</span>
            </span>
          </div>
          <p class="pb-1 text-xs text-content-muted">
            A creator above the threshold still hides when their positive
            ratio sits below this percent.
          </p>
        </div>
      </section>
    </template>
  </div>
</template>
<!--
  Vue style
-->
<style lang="css"></style>
