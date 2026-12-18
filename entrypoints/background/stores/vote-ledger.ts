/**
 * The own-vote ledger (DEV-629)
 *
 * The user's own votes, and nothing else: one entry per post, recorded only
 * after the cast returns a txid. Vote-to-Reveal gates the whole extension,
 * so every entry here is a vote the wallet signed. The side panel reads this
 * ledger to list the votes, and the host avatar badge reads it to derive a
 * profile's reveal.
 *
 * One entry per post (DEV-660): a first cast on a post appends its entry; a
 * re-cast on the same post (a direction flip, a different amount) replaces
 * that entry in place with the latest values, so the panel lists one row per
 * post. A txid already in the ledger is still a no-op: the blockchain is the
 * authority, and one transaction is one vote, so a repeated append for the
 * same txid never writes twice.
 *
 * Readers: the side panel lists the votes, and the host avatar badge derives
 * a profile's reveal from them. Both read through this store (or the storage
 * key below); nothing writes here but the background's cast handler.
 */
import type { ScriptChunkSentimentUTF8 } from 'xpi-ts/lib/lokad'

/** The direction of the user's own paid vote (never the free neutral outputs). */
export type VoteLedgerDirection = Extract<
  ScriptChunkSentimentUTF8,
  'positive' | 'negative'
>
/** One vote the user cast, with enough context to read it in the panel. */
export type VoteLedgerEntry = {
  /** The voted post's platform id (e.g. the tweet id). */
  postId: string
  /** The voted post author's platform profile id. */
  profileId: string
  /** The paid vote's direction: positive (endorse) or negative (flag). */
  direction: VoteLedgerDirection
  /** The paid vote's amount, in satoshis. */
  amountSats: number
  /** The first words of the voted post, as shown when the vote was cast. */
  targetExcerpt: string
  /** When the vote was cast (ISO 8601). */
  timestamp: string
  /** The vote transaction's txid; a txid already recorded appends nothing. */
  txid: string
}

const { defineItem } = storage

/**
 * The ledger's storage key. Exported so a context that only watches the
 * ledger (the content script's badge refresh) can key its listener without
 * duplicating the literal.
 */
export const VOTE_LEDGER_STORAGE_KEY = 'local:votes:ledger'

/**
 * Everything in one array: the ledger is small (the user's own votes) and
 * always read whole by the panel. Newest votes go to the end.
 */
const ledgerStorageItem = defineItem<VoteLedgerEntry[]>(VOTE_LEDGER_STORAGE_KEY, {
  init: () => [] as VoteLedgerEntry[],
})

class VoteLedgerStore {
  /**
   * Read the whole ledger for the panel, oldest first.
   * @returns {Promise<VoteLedgerEntry[]>} The user's own votes
   */
  async getEntries(): Promise<VoteLedgerEntry[]> {
    try {
      return await ledgerStorageItem.getValue()
    } catch (e) {
      console.error('getEntries: failed to read the own-vote ledger:', e)
      return []
    }
  }
  /**
   * Record one own vote, one entry per post. A txid already in the ledger is
   * a no-op (the blockchain is the authority, and one transaction is one
   * vote). A different txid on an already-recorded post is a re-cast: the
   * existing entry is replaced in place with the latest values, so the
   * ledger keeps one entry per post. A new post appends at the end.
   * @param entry The vote to record
   * @returns {Promise<boolean>} True when the ledger changed (an append or an in-place update), false when the txid was already recorded or storage failed
   */
  async appendEntry(entry: VoteLedgerEntry): Promise<boolean> {
    try {
      const entries = await this.getEntries()
      if (entries.some(recorded => recorded.txid === entry.txid)) {
        console.log(`appendEntry: ${entry.txid} is already in the ledger`)
        return false
      }
      const existingIndex = entries.findIndex(
        recorded => recorded.postId === entry.postId,
      )
      if (existingIndex === -1) {
        await ledgerStorageItem.setValue([...entries, entry])
        return true
      }
      const merged = [...entries]
      merged[existingIndex] = entry
      await ledgerStorageItem.setValue(merged)
      return true
    } catch (e) {
      console.error(`appendEntry: failed to record ${entry.txid}:`, e)
      return false
    }
  }
}

const voteLedgerStore = new VoteLedgerStore()
export { voteLedgerStore }
