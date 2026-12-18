<script setup lang="ts">
/**
 * The Settings page (DEV-631): the recovery phrase reveal behind its
 * warning, the restore form whose action stays disabled until the phrase
 * validates, the user-invoked wallet consolidation, the Stewardship
 * registration with its opt-in and opt-out, the appearance mode toggle,
 * and About with the extension's own version.
 */
import { computed, inject, shallowRef } from 'vue'
/** Vue components */
import { LBadge, LInlineNotice, LLink, LModeToggle } from '@lotusia/ui'
/** Modules */
import { instanceStore } from '@/entrypoints/background/stores/instance'
import { instanceMessaging, walletMessaging } from '@/entrypoints/background/messaging'
import { WalletTools } from '@/entrypoints/background/modules/wallet'
import { DEFAULT_EXPLORER_URL } from '@/utils/constants'
import { isRestorableSeedPhrase } from '@/components/settings/panel-validation'
import { PANEL_MODE_STORAGE_KEY } from '@/components/settings/panel-mode'
import PanelMigrationGate from './PanelMigrationGate.vue'
import { useConsolidation } from './use-consolidation'
import { usePanelMigrationGate } from './use-migration-gate'
/**
 * Injected shell state
 */
/** The shell's wallet reload */
const refreshWallet = inject<() => Promise<void>>('panel-refresh-wallet')!
/**
 * Vue refs
 */
/** The revealed recovery phrase; empty while hidden */
const revealedPhrase = shallowRef('')
/** The restore form's phrase, as pasted */
const restorePhrase = shallowRef('')
/** The restore's outcome line */
const restoreMessage = shallowRef('')
const restoring = shallowRef(false)
/** The registration state */
const registered = shallowRef(false)
const registering = shallowRef(false)
/** The extension's own version, read from the runtime manifest */
const version = shallowRef('')
/** The user-invoked consolidation affordance, always available */
const { consolidating, resultMessage, consolidationError, consolidate } =
  useConsolidation()
/**
 * The v1 migration gate (DEV-764): the recovery phrase, restore, and
 * registration actions refuse while the shared pending condition stands,
 * and the page's reads wait for the marker.
 */
const { gate, canOperate } = usePanelMigrationGate({
  onReady: loadSettings,
})
/**
 * View computed properties
 */
/** The restore action stays disabled until the phrase validates */
const canRestore = computed(() => isRestorableSeedPhrase(restorePhrase.value))
/**
 * Functions
 */
/**
 * Read the extension version and the instance's registration flag once the
 * migration gate is clear.
 */
async function loadSettings(): Promise<void> {
  version.value = browser.runtime.getManifest().version
  try {
    registered.value =
      (await instanceStore.getRegisterStatus()) === true
  } catch (e) {
    console.error('settings: failed to read the registration status', e)
  }
}
/**
 * Reveal the recovery phrase from the background, or hide it again.
 */
async function toggleReveal(): Promise<void> {
  if (!(await canOperate())) {
    return
  }
  if (revealedPhrase.value) {
    revealedPhrase.value = ''
    return
  }
  try {
    revealedPhrase.value = await walletMessaging.sendMessage(
      'popup:loadSeedPhrase',
      undefined,
    )
  } catch (e) {
    console.error('settings: failed to read the recovery phrase', e)
  }
}
/**
 * Restore the wallet from a validated phrase. The background rebuilds the
 * wallet from it and answers the new user-facing state; the shell reloads
 * so every page follows at once.
 */
async function restore(): Promise<void> {
  if (!(await canOperate())) {
    return
  }
  if (!canRestore.value) {
    return
  }
  restoring.value = true
  restoreMessage.value = ''
  try {
    const state = await walletMessaging.sendMessage(
      'popup:initializeWallet',
      restorePhrase.value.trim(),
    )
    if (!state) {
      restoreMessage.value = 'The restore did not complete; try again.'
    } else {
      restorePhrase.value = ''
      restoreMessage.value = 'Wallet restored.'
      await refreshWallet()
    }
  } catch (e) {
    console.error('settings: the restore failed', e)
    restoreMessage.value = 'The restore failed; try again.'
  }
  restoring.value = false
}
/**
 * Consolidate the wallet's low-value outputs. The affordance is always
 * available, never gated on the consolidation-need policy; the shell
 * reloads the wallet so the balance follows at once.
 */
async function consolidateWallet(): Promise<void> {
  if (!(await canOperate())) {
    return
  }
  await consolidate()
  await refreshWallet()
}
/**
 * Opt in: sign the mined instance id with the wallet signing key and hand
 * the signature to the background registration handler. The key material
 * crosses the extension's own channel and is never persisted here.
 */
async function register(): Promise<void> {
  if (!(await canOperate())) {
    return
  }
  registering.value = true
  try {
    const instanceId = await instanceStore.getInstanceId()
    if (!instanceId) {
      // No mined instance id yet; registration cannot proceed.
      console.warn('settings: no instance id to register')
      return
    }
    const signingKey = await walletMessaging.sendMessage(
      'popup:loadSigningKey',
      undefined,
    )
    const signature = WalletTools.signMessage(instanceId, signingKey)
    await instanceMessaging.sendMessage('popup:registerInstance', {
      optin: true,
      signature,
    })
    registered.value = true
  } catch (e) {
    console.error('settings: the registration failed', e)
  } finally {
    registering.value = false
  }
}
/**
 * Opt out: clear the registration status through the same handler, with
 * no signature and no registration request.
 */
async function optOut(): Promise<void> {
  if (!(await canOperate())) {
    return
  }
  try {
    await instanceMessaging.sendMessage('popup:registerInstance', {
      optin: false,
      signature: '',
    })
    registered.value = false
  } catch (e) {
    console.error('settings: the opt-out failed', e)
  }
}
</script>
<!--
  Vue template
-->
<template>
  <PanelMigrationGate v-if="gate === 'pending'" />
  <div v-else-if="gate === 'ready'" class="flex flex-col gap-[var(--density-section-gap)]">
    <header>
      <h1
        class="font-serif text-[26px] font-medium leading-[1.1] tracking-[-0.015em] text-content"
      >
        Settings
      </h1>
      <p class="text-sm text-content-muted">
        Keys, registration, appearance, and links.
      </p>
    </header>

    <!-- Ruled sections (DEV-651): the mockup's settings-group framing, a top
         hairline in --border-strong and a mono uppercase head, in place of
         boxed cards -->
    <section class="border-t border-border-strong pt-2">
      <h2
        class="m-0 font-mono text-[13px] font-medium leading-[1.3] tracking-[0.06em] text-content-subtle uppercase"
      >
        Recovery phrase
      </h2>
      <div class="mt-2 flex items-center justify-between gap-3">
        <div class="min-w-0">
          <p class="text-sm text-content">Your 12 words</p>
          <p class="text-xs text-content-muted">Hidden until you ask for it.</p>
        </div>
        <button
          type="button"
          class="shrink-0 rounded-lg border border-border-strong bg-surface-raised px-3 py-1.5 text-xs font-medium text-content transition-colors hover:bg-surface-sunken"
          @click="toggleReveal"
        >
          {{ revealedPhrase ? 'Hide' : 'Reveal' }}
        </button>
      </div>
      <textarea
        v-if="revealedPhrase"
        :value="revealedPhrase"
        rows="2"
        readonly
        aria-label="Recovery phrase"
        class="mt-2 w-full rounded-md border border-border-strong bg-surface-raised px-2 py-[7px] font-mono text-[13px] leading-[1.5] text-content"
      ></textarea>
      <LInlineNotice
        class="mt-2"
        label="Phrase warning"
        eyebrow="Warning"
        tone="warning"
        claim="Anyone with these words can spend your Lotus."
      />
    </section>

    <section class="border-t border-border-strong pt-2">
      <h2
        class="m-0 font-mono text-[13px] font-medium leading-[1.3] tracking-[0.06em] text-content-subtle uppercase"
      >
        Restore wallet
      </h2>
      <label class="mt-2 block">
        <span class="mb-1 block text-xs text-content-muted">Recovery phrase</span>
        <textarea
          v-model="restorePhrase"
          rows="2"
          placeholder="12 words, separated by spaces"
          class="w-full rounded-md border border-border-strong bg-surface-raised px-2 py-[7px] font-mono text-[13px] leading-[1.5] text-content outline-none"
        ></textarea>
      </label>
      <p class="mt-1 text-xs text-content-muted">
        Restoring replaces the wallet held in this browser.
      </p>
      <button
        type="button"
        :disabled="!canRestore || restoring"
        class="mt-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-50"
        :class="canRestore
          ? 'border-danger/40 bg-transparent text-danger hover:bg-surface-sunken'
          : 'border-border-strong bg-surface-raised text-content'"
        data-testid="restore-button"
        @click="restore"
      >
        {{ restoring ? 'Restoring...' : 'Restore wallet' }}
      </button>
      <p
        v-if="restoreMessage"
        class="mt-1 text-xs"
        :class="restoreMessage === 'Wallet restored.' ? 'text-success' : 'text-danger'"
        role="status"
      >
        {{ restoreMessage }}
      </p>
    </section>

    <section class="border-t border-border-strong pt-2">
      <h2
        class="m-0 font-mono text-[13px] font-medium leading-[1.3] tracking-[0.06em] text-content-subtle uppercase"
      >
        Consolidation
      </h2>
      <div class="mt-2 flex items-center justify-between gap-3">
        <div class="min-w-0">
          <p class="text-sm text-content">Consolidate wallet</p>
          <p class="text-xs text-content-muted">
            Combines low-value outputs so every vote is cheaper to spend.
          </p>
        </div>
        <button
          type="button"
          :disabled="consolidating"
          class="shrink-0 rounded-lg border border-border-strong bg-surface-raised px-3 py-1.5 text-xs font-medium text-content transition-colors hover:bg-surface-sunken disabled:pointer-events-none disabled:opacity-50"
          data-testid="consolidate-wallet-button"
          @click="consolidateWallet"
        >
          {{ consolidating ? 'Consolidating...' : 'Consolidate wallet' }}
        </button>
      </div>
      <p
        v-if="resultMessage && !consolidationError"
        class="mt-1 text-xs text-content-muted"
        role="status"
      >
        {{ resultMessage }}
      </p>
      <div v-if="consolidationError" class="mt-1 grid gap-1" role="alert">
        <p class="text-xs text-danger">{{ resultMessage }}</p>
        <details class="text-xs">
          <summary class="cursor-pointer text-content-muted">Details</summary>
          <p class="mt-1 text-content-muted">{{ consolidationError }}</p>
        </details>
      </div>
    </section>

    <section class="border-t border-border-strong pt-2">
      <h2
        class="m-0 font-mono text-[13px] font-medium leading-[1.3] tracking-[0.06em] text-content-subtle uppercase"
      >
        Stewardship registration
      </h2>
      <div class="mt-2 flex items-center justify-between gap-3">
        <div class="min-w-0">
          <p class="text-sm text-content">Status</p>
          <p class="text-xs text-content-muted">
            Signs your instance id. Never exposes keys.
          </p>
        </div>
        <div class="flex shrink-0 items-center gap-2">
          <LBadge :tone="registered ? 'success' : 'neutral'">
            {{ registered ? 'Registered' : 'Not registered' }}
          </LBadge>
          <!-- The mockup draws Opt out as an accent link, not a button
               (DEV-651); the handler runs on click, navigation prevented -->
          <LLink v-if="registered" href="#settings" data-testid="opt-out-link" @click.prevent="optOut">
            Opt out
          </LLink>
          <button
            v-else
            type="button"
            :disabled="registering"
            class="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-on-primary transition-colors hover:bg-primary-hover disabled:pointer-events-none disabled:opacity-50"
            @click="register"
          >
            {{ registering ? 'Registering...' : 'Register' }}
          </button>
        </div>
      </div>
    </section>

    <section class="border-t border-border-strong pt-2">
      <h2
        class="m-0 font-mono text-[13px] font-medium leading-[1.3] tracking-[0.06em] text-content-subtle uppercase"
      >
        Appearance
      </h2>
      <div class="mt-2 flex items-center justify-between gap-3">
        <div class="min-w-0">
          <p class="text-sm text-content">Theme</p>
          <p class="text-xs text-content-muted">
            Follows the system unless you pick one.
          </p>
        </div>
        <LModeToggle
          :storage-key="PANEL_MODE_STORAGE_KEY"
          label="Theme"
          class="shrink-0"
        />
      </div>
    </section>

    <section class="border-t border-border-strong pt-2">
      <h2
        class="m-0 font-mono text-[13px] font-medium leading-[1.3] tracking-[0.06em] text-content-subtle uppercase"
      >
        About
      </h2>
      <div class="mt-2 flex items-center justify-between gap-3">
        <span class="text-sm text-content-muted">Version</span>
        <span data-numeric class="font-mono text-sm text-content">{{ version }}</span>
      </div>
      <div class="mt-2 flex items-center gap-3">
        <LLink :href="DEFAULT_EXPLORER_URL" external>Explorer</LLink>
      </div>
      <p class="mt-2 text-xs text-content-muted">
        Docs and support live on lotusia.org.
      </p>
    </section>
  </div>
</template>
<!--
  Vue style
-->
<style lang="css"></style>
