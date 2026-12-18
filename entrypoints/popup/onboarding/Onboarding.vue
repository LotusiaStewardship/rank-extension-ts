<script lang="ts" setup>
/**
 * The onboarding flow (DEV-634, DEV-652): the six-step first run the
 * mockup draws at frames 6 to 12, replacing the first-run glance. The
 * shell owns the step strip, the caption, every write, and the pinned
 * footer row (the mockup's `auto/1fr/auto` grid): each step's actions
 * render in the footer, outside the scroll, so the buttons never scroll
 * away. The wallet initializes from the confirmed phrase (create) or the
 * validated paste (import), the backup flag is written on that
 * confirmation, registration runs the one opt-in path the Settings page
 * uses, and the vote amount lands in the settings store. An existing
 * wallet never reaches this flow; the popup shell decides that before
 * mounting it.
 */
/** Vue components */
import { computed, shallowRef } from 'vue'
import OnboardingWelcome from './OnboardingWelcome.vue'
import OnboardingSeed from './OnboardingSeed.vue'
import OnboardingImport from './OnboardingImport.vue'
import OnboardingConfirm from './OnboardingConfirm.vue'
import OnboardingRegister from './OnboardingRegister.vue'
import OnboardingVoteAmount from './OnboardingVoteAmount.vue'
import OnboardingReady from './OnboardingReady.vue'
/** Types */
import type { UIWalletState } from '@/entrypoints/background/stores/wallet'
/** Modules */
import { instanceStore } from '@/entrypoints/background/stores/instance'
import { walletStore } from '@/entrypoints/background/stores/wallet'
import { migrationStore } from '@/entrypoints/background/stores/migration'
import { settingsStore } from '@/entrypoints/background/stores/settings'
import {
  instanceMessaging,
  walletMessaging,
} from '@/entrypoints/background/messaging'
import {
  WalletBuilder,
  WalletTools,
} from '@/entrypoints/background/modules/wallet'
import {
  canOpenWorkspace,
  openWorkspace,
} from '@/entrypoints/popup/open-workspace'
import {
  confirmWordsMatch,
  evaluateImportPhrase,
  normalizedVoteAmount,
  pickConfirmPositions,
  seedWords,
  stepCaption,
  stepNumberOf,
  stepStrip,
  submitRegistration,
  type OnboardingStep,
  type StripState,
} from './state'
/**
 * Vue properties
 */
const props = defineProps<{
  /** The step the flow opens on; the migration failure path opens import */
  initialStep?: OnboardingStep
}>()
/**
 * Vue emits
 */
const emit = defineEmits(['complete'])
/**
 * Vue refs
 */
/** The screen the flow is on */
const step = shallowRef<OnboardingStep>(props.initialStep ?? 'welcome')
/** The generated phrase on the create path */
const draftPhrase = shallowRef('')
/** Whether the seed grid shows the words */
const revealed = shallowRef(true)
/** Whether the user confirmed writing the words down */
const wroteDown = shallowRef(false)
/** The pasted phrase on the import path, as typed */
const importPhrase = shallowRef('')
/** The 1-based positions the confirm step asks for */
const confirmPositions = shallowRef<number[]>([])
/** The typed confirm answers, in the positions' order */
const confirmAnswers = shallowRef<string[]>([])
/** The wallet state the initialized wallet answered with */
const walletState = shallowRef<UIWalletState | undefined>(undefined)
/** The quiet failure line of the wallet init round */
const initError = shallowRef('')
/** Whether the wallet registered with the Stewardship */
const registered = shallowRef(false)
/** Whether the registration round is in flight */
const registering = shallowRef(false)
/** The quiet failure line of the registration round */
const registerError = shallowRef('')
/** The vote amount as preset or typed, in XPI */
const voteAmount = shallowRef('100')
/**
 * View computed properties
 */
/** The import field's lifecycle, derived from the paste */
const importEvaluation = computed(() => evaluateImportPhrase(importPhrase.value))
/** Whether the typed vote amount can be stored */
const voteAmountValid = computed(
  () => normalizedVoteAmount(voteAmount.value) !== undefined,
)
/** The stored vote amount, for the ready card */
const storedVoteAmount = computed(
  () => normalizedVoteAmount(voteAmount.value) ?? '100',
)
/** The six strip segments for the current screen */
const strip = computed<StripState[]>(() => stepStrip(step.value))
/** Whether the confirm step's answers match the phrase; the footer's gate */
const confirmReady = computed(() =>
  confirmWordsMatch(draftPhrase.value, confirmPositions.value, confirmAnswers.value),
)
/** Firefox keeps the popup only; the ready step's workspace action compiles out */
const showWorkspace = canOpenWorkspace()
/**
 * Functions
 */
/**
 * Initialize the wallet from a phrase the user proved or pasted, then
 * write the backup flag: a confirmed copy or a pasted phrase is a
 * backed-up phrase, so the glance's reminder clears.
 * @param seedPhrase - The phrase to build the wallet from
 * @returns {Promise<UIWalletState | undefined>} The wallet state, or undefined on failure
 */
async function initializeWallet(
  seedPhrase: string,
): Promise<UIWalletState | undefined> {
  try {
    const state = await walletMessaging.sendMessage(
      'popup:initializeWallet',
      seedPhrase,
    )
    if (!state) {
      return undefined
    }
    walletState.value = state
    await walletStore.setBackupConfirmed(true)
    return state
  } catch (e) {
    console.error('onboarding: the wallet did not initialize', e)
    return undefined
  }
}
/** Enter the create path with a freshly generated phrase */
function startCreate(): void {
  draftPhrase.value = WalletBuilder.newMnemonic().toString()
  revealed.value = true
  wroteDown.value = false
  step.value = 'seed'
}
/** Enter the import path with an empty paste */
function startImport(): void {
  importPhrase.value = ''
  step.value = 'import'
}
/** Leave the seed step for the confirm step with fresh positions */
function beginConfirm(): void {
  confirmPositions.value = pickConfirmPositions()
  confirmAnswers.value = ['', '', '']
  step.value = 'confirm'
}
/** Store one confirm answer; the gate recomputes from the answers */
function answerConfirm(index: number, answer: string): void {
  confirmAnswers.value = confirmAnswers.value.map((current, slot) =>
    slot === index ? answer : current,
  )
}
/** Confirm the created backup: initialize the wallet, then register */
async function completeConfirm(): Promise<void> {
  initError.value = ''
  const state = await initializeWallet(draftPhrase.value)
  if (!state) {
    initError.value = 'The wallet did not initialize; try again.'
    return
  }
  step.value = 'register'
}
/** Confirm the imported phrase: initialize the wallet, then register */
async function completeImport(): Promise<void> {
  const evaluation = importEvaluation.value
  if (evaluation.status !== 'ready' || !evaluation.phrase) {
    return
  }
  initError.value = ''
  const state = await initializeWallet(evaluation.phrase)
  if (!state) {
    initError.value = 'The wallet did not import; try again.'
    return
  }
  step.value = 'register'
}
/** Enter the vote amount step with the stored amount */
async function goToVoteAmount(): Promise<void> {
  try {
    const setting = await settingsStore.voteAmountStorageItem.getValue()
    voteAmount.value = setting?.value ?? '100'
  } catch (e) {
    console.error('onboarding: the vote amount could not be read', e)
    voteAmount.value = '100'
  }
  step.value = 'voteAmount'
}
/**
 * Run the registration round: sign the mined instance id and hand the
 * signature to the background handler. A failed round keeps the user on
 * the step with the quiet line; Not now moves on either way.
 */
async function register(): Promise<void> {
  registering.value = true
  registerError.value = ''
  try {
    const sent = await submitRegistration({
      getInstanceId: async () => {
        const instanceId = await instanceStore.getInstanceId()
        if (!instanceId) {
          throw new Error('the instance id is unavailable')
        }
        return instanceId
      },
      loadSigningKey: async () => {
        const signingKey = await walletMessaging.sendMessage(
          'popup:loadSigningKey',
          undefined,
        )
        if (!signingKey) {
          throw new Error('the wallet signing key is unavailable')
        }
        return signingKey
      },
      sign: (payload, signingKey) =>
        WalletTools.signMessage(payload, signingKey),
      register: data =>
        instanceMessaging.sendMessage('popup:registerInstance', data),
    })
    if (sent) {
      registered.value = true
      await goToVoteAmount()
    } else {
      registerError.value =
        'Registration did not complete; try again or choose Not now.'
    }
  } catch (e) {
    console.error('onboarding: the registration failed', e)
    registerError.value =
      'Registration did not complete; try again or choose Not now.'
  } finally {
    registering.value = false
  }
}
/** Decline registration for now: a decision, not a dismissal */
function skipRegistration(): void {
  goToVoteAmount().catch(e =>
    console.error('onboarding: the vote amount step failed to open', e),
  )
}
/** Store the vote amount and move to ready */
async function saveVoteAmount(): Promise<void> {
  const value = normalizedVoteAmount(voteAmount.value)
  if (!value) {
    return
  }
  try {
    await settingsStore.voteAmountStorageItem.setValue({
      name: 'voteAmount',
      type: 'input',
      value,
    })
  } catch (e) {
    console.error('onboarding: the vote amount could not be stored', e)
  }
  step.value = 'ready'
}
/**
 * Finish the flow; the popup shell takes over with the glance. Fresh
 * onboarding completion writes the migration marker too, so the gate
 * never re-fires on a wallet created here.
 */
async function done(): Promise<void> {
  try {
    await migrationStore.setCompleted(true)
  } catch (e) {
    console.error('onboarding: the migration marker could not be written', e)
  }
  emit('complete')
}
/** Open the workspace panel, then finish the flow */
async function openPanel(): Promise<void> {
  try {
    await openWorkspace()
  } catch (e) {
    console.error('failed to open the workspace panel', e)
  }
  await done()
}
</script>
<!--
  Vue template
-->
<template>
  <div class="grid h-full min-h-0 grow grid-rows-[auto_minmax(0,1fr)_auto]">
    <header
      class="flex shrink-0 items-center justify-between gap-2.5 border-b border-border px-3.5 py-3"
    >
      <div class="flex min-w-0 items-baseline gap-[7px]">
        <span class="font-serif text-lg font-semibold leading-none tracking-tight">
          Lotusia
        </span>
        <span
          class="font-mono text-xs font-medium uppercase leading-none tracking-[0.13em] text-content-subtle"
        >
          RANK
        </span>
      </div>
      <span data-testid="onboarding-step-count" data-numeric class="font-mono text-xs text-content-subtle">
        {{ stepNumberOf(step) }} / 6
      </span>
    </header>
    <main
      class="hidden-scrollbar flex min-h-0 flex-col gap-2 overflow-y-auto px-3.5 py-3"
    >
      <div class="grid grid-cols-6 gap-[3px]" aria-hidden="true">
        <span
          v-for="(segment, index) in strip"
          :key="index"
          class="h-[3px] rounded-full"
          :class="segment === 'done'
            ? 'bg-content/55'
            : segment === 'now'
              ? 'bg-content'
              : 'bg-border'"
        ></span>
      </div>
      <p data-testid="onboarding-step-caption" class="m-0 font-mono text-xs leading-snug text-content-subtle">
        {{ stepCaption(step) }}
      </p>
      <p
        v-if="initError"
        data-testid="onboarding-init-error"
        class="m-0 text-xs leading-snug text-danger"
        role="status"
      >
        {{ initError }}
      </p>
      <OnboardingWelcome v-if="step === 'welcome'" @create="startCreate" @import="startImport" />
      <OnboardingSeed
        v-else-if="step === 'seed'"
        :words="seedWords(draftPhrase)"
        :revealed="revealed"
        :wrote-down="wroteDown"
        @toggle-reveal="revealed = !revealed"
        @update:wroteDown="wroteDown = $event"
      />
      <OnboardingImport
        v-else-if="step === 'import'"
        :phrase="importPhrase"
        :status="importEvaluation.status"
        :error="importEvaluation.error"
        @update:phrase="importPhrase = $event"
      />
      <OnboardingConfirm
        v-else-if="step === 'confirm'"
        :phrase="draftPhrase"
        :positions="confirmPositions"
        :answers="confirmAnswers"
        @answer="answerConfirm"
      />
      <OnboardingRegister
        v-else-if="step === 'register'"
        :error="registerError"
      />
      <OnboardingVoteAmount
        v-else-if="step === 'voteAmount'"
        :amount="voteAmount"
        @update:amount="voteAmount = $event"
      />
      <OnboardingReady
        v-else
        :address="walletState?.address ?? ''"
        :vote-amount="storedVoteAmount"
        :registered="registered"
      />
    </main>
    <footer
      data-testid="onboarding-footer"
      class="border-t border-border px-3.5 pb-3 pt-2.5"
    >
      <p
        v-if="step === 'welcome'"
        data-testid="onboarding-welcome-price"
        class="m-0 flex items-baseline justify-between gap-2.5 font-mono text-xs text-content-muted"
      >
        <span data-numeric>100 XPI per vote</span>
      </p>
      <div v-else-if="step === 'seed'" class="flex gap-2">
        <button
          type="button"
          class="inline-flex min-h-10 flex-1 items-center justify-center rounded-md border border-border-strong bg-surface-raised px-3 text-[13px] font-medium text-content transition-colors hover:border-content-muted"
          @click="step = 'welcome'"
        >
          Back
        </button>
        <button
          type="button"
          data-testid="onboarding-seed-continue"
          :disabled="!wroteDown"
          class="inline-flex min-h-10 flex-1 items-center justify-center rounded-md bg-primary px-3 text-[16px] font-medium text-on-primary transition-colors hover:bg-primary-hover disabled:pointer-events-none disabled:bg-border disabled:text-content-subtle"
          @click="beginConfirm"
        >
          Continue
        </button>
      </div>
      <div v-else-if="step === 'import'" class="flex gap-2">
        <button
          type="button"
          class="inline-flex min-h-10 flex-1 items-center justify-center rounded-md border border-border-strong bg-surface-raised px-3 text-[13px] font-medium text-content transition-colors hover:border-content-muted"
          @click="step = 'welcome'"
        >
          Back
        </button>
        <button
          type="button"
          data-testid="onboarding-import-submit"
          :disabled="importEvaluation.status !== 'ready'"
          class="inline-flex min-h-10 flex-1 items-center justify-center rounded-md bg-primary px-3 text-[16px] font-medium text-on-primary transition-colors hover:bg-primary-hover disabled:pointer-events-none disabled:bg-border disabled:text-content-subtle"
          @click="completeImport"
        >
          Import wallet
        </button>
      </div>
      <div v-else-if="step === 'confirm'" class="flex gap-2">
        <button
          type="button"
          data-testid="onboarding-confirm-continue"
          :disabled="!confirmReady"
          class="inline-flex min-h-10 w-full flex-1 items-center justify-center rounded-md bg-primary px-3 text-[16px] font-medium text-on-primary transition-colors hover:bg-primary-hover disabled:pointer-events-none disabled:bg-border disabled:text-content-subtle"
          @click="completeConfirm"
        >
          Continue
        </button>
      </div>
      <div v-else-if="step === 'register'" class="flex gap-2">
        <button
          type="button"
          data-testid="onboarding-register-skip"
          :disabled="registering"
          class="inline-flex min-h-10 flex-1 items-center justify-center rounded-md border border-border-strong bg-surface-raised px-3 text-[13px] font-medium text-content transition-colors hover:border-content-muted disabled:pointer-events-none disabled:opacity-50"
          @click="skipRegistration"
        >
          Not now
        </button>
        <button
          type="button"
          data-testid="onboarding-register-submit"
          :disabled="registering"
          class="inline-flex min-h-10 flex-1 items-center justify-center rounded-md bg-primary px-3 text-[16px] font-medium text-on-primary transition-colors hover:bg-primary-hover disabled:pointer-events-none disabled:opacity-50"
          @click="register"
        >
          {{ registering ? 'Registering...' : 'Register' }}
        </button>
      </div>
      <div v-else-if="step === 'voteAmount'" class="flex gap-2">
        <button
          type="button"
          class="inline-flex min-h-10 flex-1 items-center justify-center rounded-md border border-border-strong bg-surface-raised px-3 text-[13px] font-medium text-content transition-colors hover:border-content-muted"
          @click="step = 'register'"
        >
          Back
        </button>
        <button
          type="button"
          data-testid="onboarding-vote-continue"
          :disabled="!voteAmountValid"
          class="inline-flex min-h-10 flex-1 items-center justify-center rounded-md bg-primary px-3 text-[16px] font-medium text-on-primary transition-colors hover:bg-primary-hover disabled:pointer-events-none disabled:bg-border disabled:text-content-subtle"
          @click="saveVoteAmount"
        >
          Continue
        </button>
      </div>
      <div v-else class="flex gap-2">
        <button
          type="button"
          data-testid="onboarding-ready-done"
          class="inline-flex min-h-10 flex-1 items-center justify-center rounded-md border border-border-strong bg-surface-raised px-3 text-[13px] font-medium text-content transition-colors hover:border-content-muted"
          @click="done"
        >
          Done
        </button>
        <button
          v-if="showWorkspace"
          type="button"
          data-testid="onboarding-ready-workspace"
          class="inline-flex min-h-10 flex-1 items-center justify-center rounded-md bg-primary px-3 text-[16px] font-medium text-on-primary transition-colors hover:bg-primary-hover"
          @click="openPanel"
        >
          Open workspace
        </button>
      </div>
    </footer>
  </div>
</template>
<!--
  Vue style
-->
<style lang="css"></style>
