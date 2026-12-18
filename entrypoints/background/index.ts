import {
  WalletManager,
  WalletBuilder,
} from '@/entrypoints/background/modules/wallet'
import {
  walletStore,
  instanceStore,
  type ExtensionInstance,
} from '@/entrypoints/background/stores'
import { voteLedgerStore } from '@/entrypoints/background/stores/vote-ledger'
import { migrationStore } from '@/entrypoints/background/stores/migration'
import { migrationLifecycleAction } from '@/entrypoints/background/modules/migration'
import {
  instanceMessaging,
  walletMessaging,
  panelMessaging,
} from '@/entrypoints/background/messaging'
import type { DefragFailure } from '@/entrypoints/background/messaging'
import { registerDashboardProtocol } from '@/entrypoints/background/modules/dashboard'
import assert from 'assert'

export default defineBackground({
  persistent: true,
  type: 'module',
  main: () => {
    /** Instantiated `WalletManager` used during background service-worker runtime */
    const walletManager = new WalletManager()
    /**
     * Register the dashboard-extension protocol (ADR-0011): presence
     * discovery on the dashboard origin plus the authenticated connect /
     * heartbeat / state driver. It validates origins itself and never
     * sees wallet state.
     */
    registerDashboardProtocol()
    /**
     * The v1-to-v2 migration detection (DEV-670): on install the fresh
     * state has no v1 wallet, an update may carry one, and every browser
     * start re-checks the stored seed phrase against the marker.
     */
    browser.runtime.onInstalled.addListener(({ reason }) => {
      if (reason === 'install' || reason === 'update') {
        void runMigrationDetection(reason)
      }
    })
    browser.runtime.onStartup.addListener(() => {
      void runMigrationDetection('startup')
    })
    /**
     *
     *  Register Event Handlers
     *
     */
    /**
     * Register the extension instance with the Lotusia Stewardship
     */
    instanceMessaging.onMessage(
      'popup:registerInstance',
      async ({ sender, data }) => {
        validateMessageSender(sender.id)
        const { optin, signature } = data
        // this user is cringe
        if (!optin) {
          return void (await instanceStore.setRegisterStatus(false))
        }
        // this user is based
        await instanceStore.setRegisterStatus(true)
        const instance = await instanceStore.getInstance()
        try {
          const result = await registerInstance(instance!, signature)
          console.log(result)
          if (result.success) {
            console.log('received onboarding fund from The Lotusia Stewardship')
          }
        } catch (e) {
          console.warn(e)
        }
      },
    )
    /**
     * Load the signing key from the wallet manager
     */
    walletMessaging.onMessage('popup:loadSigningKey', async ({ sender }) => {
      validateMessageSender(sender.id)
      if (await migrationStore.needsMigration()) {
        throw new Error(
          'The wallet migration must finish before loading the signing key.',
        )
      }
      return walletManager.signingKey
    })
    /**
     * Initialize the seed phrase for the wallet manager.
     * Left unguarded: the popup recovery import path on the migration
     * screen reaches this handler while the marker is still absent after
     * a failed marker write.
     */
    walletMessaging.onMessage(
      'popup:initializeWallet',
      async ({ sender, data: seedPhrase }) => {
        validateMessageSender(sender.id)
        // if WalletManager is already initialized, deinitialize it
        if (walletManager.seedPhrase) {
          await walletManager.deinit()
        }
        // Build a new wallet state from the generated seed phrase
        const walletState = WalletBuilder.buildWalletState(seedPhrase)
        // Save the new wallet into local storage
        await walletStore.saveWalletState(walletState)
        await walletManager.init()
        // Generate extension instanceId
        const instanceId = await instanceStore.getInstanceId()
        if (!instanceId) {
          const instance = await newInstance(browser.runtime.id)
          await instanceStore.saveExtensionInstance(instance)
        }
        // set/reset some store values
        await instanceStore.setAuthorizationHeader('')
        // Return the new wallet details to the popup UI
        return walletManager.uiWalletState
      },
    )
    /**
     * Load the wallet state from the wallet manager.
     * Exempt from the migration guard: read-only UI state with no key
     * material or mutation path, and no surface calls it while the
     * migration is pending (the popup gate reads its summary from the
     * stores and the panel blocks its reads behind its own gate).
     */
    walletMessaging.onMessage('popup:loadWalletState', ({ sender }) => {
      try {
        validateMessageSender(sender.id)
        return walletManager.uiWalletState
      } catch (e) {
        console.error(e)
      }
    })
    /**
     * Check if the wallet needs to be consolidated. Guarded while the
     * migration is pending: no surface needs the read-only flag until the
     * gate clears.
     */
    walletMessaging.onMessage(
      'popup:needsUtxoConsolidation',
      async ({ sender }) => {
        validateMessageSender(sender.id)
        if (await migrationStore.needsMigration()) {
          throw new Error(
            'The wallet migration must finish before checking whether the wallet needs consolidation.',
          )
        }
        try {
          return walletManager.needsUtxoConsolidation
        } catch (e) {
          console.error('error during "popup:needsUtxoConsolidation"', e)
          return false
        }
      },
    )
    /**
     * Consolidate the wallet's UTXO set. A success answers the txids,
     * whose empty array means nothing needed consolidating; a failure
     * answers the `DefragFailure` shape with the raw reason, so the
     * panel can tell the two apart (DEV-658).
     */
    walletMessaging.onMessage('popup:defragWallet', async ({ sender }) => {
      try {
        validateMessageSender(sender.id)
        if (await migrationStore.needsMigration()) {
          throw new Error(
            'The wallet migration must finish before consolidating the wallet.',
          )
        }
        return await walletManager.enqueueOperation<string[]>(
          walletManager.handlePopupDefragWallet,
          undefined,
        )
      } catch (e) {
        console.error('error during "popup:consolidateWallet"', e)
        const failure: DefragFailure = {
          defragFailed: true,
          reason: e instanceof Error ? e.message : String(e),
        }
        return failure
      }
    })
    /**
     * Send Lotus to an address
     */
    walletMessaging.onMessage('popup:sendLotus', async ({ sender, data }) => {
      try {
        validateMessageSender(sender.id)
        if (await migrationStore.needsMigration()) {
          throw new Error(
            'The wallet migration must finish before sending Lotus.',
          )
        }
        const txid = await walletManager.enqueueOperation<string>(
          walletManager.handlePopupSendLotus,
          data,
        )
        console.log(
          `successfully sent ${data.outValue} sats to ${data.outAddress}`,
          txid,
        )
        return txid
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } catch (e: any) {
        console.error('error during "popup:sendLotus"', e)
        return e.message
      }
    })
    /**
     * Submit a RANK vote
     */
    walletMessaging.onMessage(
      'content-script:submitRankVote',
      async ({ sender, data }) => {
        // get the first RANK output to log the vote
        // first output is the paid RANK output
        // `ranks[0]` is defined: the only `submitRankVote` sender pushes the paid output unconditionally
        const { platform, profileId, sentiment, postId } = data.ranks[0]!
        try {
          validateMessageSender(sender.id)
          if (await migrationStore.needsMigration()) {
            throw new Error('The wallet migration must finish before voting.')
          }
          const txid = await walletManager.enqueueOperation<string>(
            walletManager.handlePopupSubmitRankVote,
            data,
          )
          console.log(
            `successfully cast ${sentiment} vote for ${platform}/${profileId}/${postId}`,
            txid,
          )
          // record the user's own vote for the side panel: only the paid
          // output is an own vote, and the ledger takes it only once the
          // cast has returned its txid
          if (sentiment === 'positive' || sentiment === 'negative') {
            await voteLedgerStore.appendEntry({
              postId: postId ?? '',
              profileId,
              direction: sentiment,
              amountSats: Number(data.voteAmountSats),
              targetExcerpt: data.excerpt ?? '',
              timestamp: new Date().toISOString(),
              txid,
            })
          }
          return txid
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } catch (e: any) {
          console.error('error during "content-script:submitRankVote"', e)
          return e.message
        }
      },
    )
    /**
     * Read the own-vote ledger for the side panel
     */
    panelMessaging.onMessage('panel:getVoteLedger', ({ sender }) => {
      validateMessageSender(sender.id)
      return voteLedgerStore.getEntries()
    })
    /**
     * Get the 20-byte P2PKH (scriptPayload) from the wallet manager.
     * Exempt from the migration guard: public address data only, with no
     * key material or wallet mutation.
     */
    walletMessaging.onMessage(
      'content-script:getScriptPayload',
      async ({ sender, data }) => {
        try {
          validateMessageSender(sender.id)
          return walletManager.scriptPayload
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } catch (e: any) {
          throw new Error(
            `error during 'content-script:getScriptPayload': ${e.message}`,
          )
        }
      },
    )
    /**
     * Load the seed phrase from the wallet manager
     */
    walletMessaging.onMessage('popup:loadSeedPhrase', async ({ sender }) => {
      validateMessageSender(sender.id)
      if (await migrationStore.needsMigration()) {
        throw new Error(
          'The wallet migration must finish before revealing the recovery phrase.',
        )
      }
      try {
        return walletManager.seedPhrase
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } catch (e: any) {
        throw new Error(`error during 'popup:loadSeedPhrase': ${e.message}`)
      }
    })
    // Load wallet state, or open popup ui to generate seed for new wallet state
    walletManager
      .init()
      .then(async () => {
        console.log('initialized wallet manager')
      })
      .catch(async () => {
        browser.action.openPopup()
      })
    /**
     *
     *  Function Definitions
     *
     */
    /**
     * Run the migration detection for one lifecycle event: v1 presence is
     * a non-empty seed phrase with the marker absent. A fresh install or a
     * walletless state records the marker so the gate never fires there; a
     * v1 wallet leaves the marker absent so the gate stays armed.
     * @param trigger The lifecycle event that ran the detection
     */
    async function runMigrationDetection(
      trigger: 'install' | 'update' | 'startup',
    ): Promise<void> {
      try {
        const hasSeedPhrase = await walletStore.hasSeedPhrase()
        const migrationCompleted = await migrationStore.getCompleted()
        const action = migrationLifecycleAction(
          hasSeedPhrase,
          migrationCompleted,
        )
        if (action === 'pending') {
          console.log(
            `[rank] v1 wallet detected (${trigger}); migration gate armed`,
          )
          return
        }
        if (action === 'mark-completed') {
          await migrationStore.setCompleted(true)
          console.log(
            `[rank] no v1 wallet present (${trigger}); migration recorded complete`,
          )
        }
      } catch (e) {
        console.error(`[rank] migration detection failed (${trigger})`, e)
      }
    }
    /**
     * Validate if this extension requests background service-worker action
     * @param senderId The ID of the message sender, usually extension ID
     * @returns {boolean} `true` if the message sender is valid, `false` otherwise
     */
    function validateMessageSender(senderId?: string): void {
      assert(senderId, 'there is no sender ID to validate, will not proceed')
      assert(
        senderId === browser.runtime.id,
        `sender ID "${senderId}" does not match our extension ID ${browser.runtime.id}`,
      )
    }

    async function registerInstance(
      instance: ExtensionInstance,
      signature: string,
    ) {
      // send HTTP POST request with instance info to receive onboarding
      const result = await fetch(
        'https://rank.lotusia.org/api/v1/instance',
        {
          method: 'post',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            ...instance,
            scriptPayload: walletManager.scriptPayload,
            signature,
          }),
        },
      )
      return await result.json()
    }
  },
})
