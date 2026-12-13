<script setup lang="ts">
/**
 * The instance registration opt-in (DEV-559).
 *
 * The backend registration path and the onboarding fund exist; the v1
 * form was dead code, never mounted. Opting in signs the mined instance
 * id with the wallet signing key and sends it to the background, which
 * persists the opt-in and posts the registration request. Nothing leaves
 * the extension: the WIF reaches the popup over the extension's own
 * channel, the signature is built here, and key material is never
 * persisted in the popup or sent off-device.
 */
import { LCard } from '@lotusia/ui'
import { instanceStore } from '@/entrypoints/background/stores/instance'
import {
  instanceMessaging,
  walletMessaging,
} from '@/entrypoints/background/messaging'
import { WalletTools } from '@/entrypoints/background/modules/wallet'
/**
 * Vue refs
 */
const registering = shallowRef(false)
/**
 * Functions
 */
/**
 * Opt in: sign the instance id with the wallet signing key and hand the
 * signature to the background registration handler
 */
async function optIn() {
  registering.value = true
  try {
    const instanceId = await instanceStore.getInstanceId()
    if (!instanceId) {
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
  } finally {
    registering.value = false
  }
}
/**
 * Opt out: clear the registration status without a registration request
 */
async function optOut() {
  await instanceMessaging.sendMessage('popup:registerInstance', {
    optin: false,
    signature: '',
  })
}
</script>
<template>
  <LCard padding="sm">
    <div class="space-y-3">
      <h5 class="text-base font-semibold text-content">Instance registration</h5>
      <p class="text-sm text-content-muted">
        Register this wallet instance with the Lotusia Stewardship to receive
        the news bulletin and engagement rewards, including the onboarding
        fund. Opting in signs your instance id with your wallet key and sends
        the signature with the registration request; your keys never leave the
        extension.
      </p>
      <div class="flex gap-2">
        <button
          type="button"
          :disabled="registering"
          class="rounded-lg border border-border-strong px-3 py-1.5 text-sm font-medium text-primary-text transition-colors hover:bg-surface-sunken disabled:pointer-events-none disabled:opacity-50"
          @click="optIn"
        >
          Opt in
        </button>
        <button
          type="button"
          :disabled="registering"
          class="rounded-lg border border-border-strong px-3 py-1.5 text-sm font-medium text-content-muted transition-colors hover:bg-surface-sunken disabled:pointer-events-none disabled:opacity-50"
          @click="optOut"
        >
          Not now
        </button>
      </div>
      <p v-if="registering" class="text-xs text-content-muted" role="status">
        Sending registration...
      </p>
    </div>
  </LCard>
</template>
