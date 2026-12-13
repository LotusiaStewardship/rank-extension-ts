import { defineExtensionMessaging } from '@webext-core/messaging'
import type { VoteLedgerEntry } from '@/entrypoints/background/stores/vote-ledger'

interface PanelMessaging {
  /** The panel reads the user's own-vote ledger through the background, which owns the store. */
  'panel:getVoteLedger': () => Promise<VoteLedgerEntry[]>
}

const panelMessaging = defineExtensionMessaging<PanelMessaging>()
export { panelMessaging }
