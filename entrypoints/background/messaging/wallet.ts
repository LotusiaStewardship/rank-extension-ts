import { defineExtensionMessaging } from '@webext-core/messaging'
import type { OutPoint } from 'chronik-client'
import type { TransactionOutputRANK } from 'xpi-ts/lib/lokad'
import type { UIWalletState } from '@/entrypoints/background/stores'

interface WalletMessaging {
  'popup:loadSigningKey': () => string
  'popup:loadSeedPhrase': () => string
  'popup:loadWalletState': () => UIWalletState
  'popup:initializeWallet': (seedPhrase: string) => Promise<UIWalletState>
  'popup:needsUtxoConsolidation': () => boolean
  'popup:defragWallet': () => Promise<string[]>
  'popup:sendLotus': ({
    outAddress,
    outValue,
  }: {
    outAddress: string
    outValue: number
  }) => Promise<string>
  'content-script:getScriptPayload': () => Promise<string>
  'content-script:submitRankVote': ({
    ranks,
    voteAmountSats,
    excerpt,
  }: {
    ranks: TransactionOutputRANK[]
    voteAmountSats: string
    /** The first words of the voted post, for the own-vote ledger; the sender sets it when it has the post text. */
    excerpt?: string
  }) => Promise<string>
}

const walletMessaging = defineExtensionMessaging<WalletMessaging>()
export { walletMessaging }
