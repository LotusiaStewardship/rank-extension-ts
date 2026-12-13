/**
 * The Overview page's revealed aggregates (DEV-631).
 *
 * Each ledger row carries the revealed aggregate for the one target the
 * user's own vote created: the row exists because the user voted, and the
 * aggregate is the vote's public consequence. The aggregate comes from the
 * same RANK API the content script reads, one request per ledger row, with
 * the wallet's script payload so the answer reflects the wallet's own
 * records.
 *
 * Failure shapes: a network failure rejects with `TypeError` (fetch's own
 * signature, the offline marker), and an API failure rejects with a plain
 * `Error` (the offline gate tells the two apart). The API also answers
 * targets with no revealed votes yet; those resolve as zero counts, and
 * the row copy says so rather than showing a fabricated percentage.
 */
import { DEFAULT_RANK_API } from '@/utils/constants'

/** One target's revealed vote counts, as the Overview rows show them. */
export type RankAggregate = {
  votesPositive: number
  votesNegative: number
}

/**
 * Fetch one target's revealed aggregate from the RANK API.
 * @param profileId - The voted post author's platform profile id
 * @param postId - The voted post's platform id
 * @param scriptPayload - The wallet's script payload, sent so the answer reflects the wallet's own records
 * @param fetchImpl - The fetcher, injected so tests run without a network
 * @returns {Promise<RankAggregate>} The revealed vote counts, zeroed when the API knows the target but has no votes yet
 * @throws {TypeError} On a network failure (fetch's own shape)
 * @throws {Error} On an API failure (a non-OK answer or an error payload)
 */
export async function fetchPostAggregate(
  profileId: string,
  postId: string,
  scriptPayload: string,
  fetchImpl: typeof fetch = fetch,
): Promise<RankAggregate> {
  const url =
    `${DEFAULT_RANK_API}/twitter/${encodeURIComponent(profileId.toLowerCase())}/` +
    `${encodeURIComponent(postId)}?scriptPayload=${encodeURIComponent(scriptPayload)}`
  const response = await fetchImpl(url)
  if (!response.ok) {
    throw new Error(`rank api answered ${response.status}`)
  }
  const data = (await response.json()) as {
    votesPositive?: number
    votesNegative?: number
    error?: string
  }
  if (typeof data.error === 'string') {
    throw new Error(`rank api answered an error: ${data.error}`)
  }
  return {
    votesPositive: Number(data.votesPositive ?? 0),
    votesNegative: Number(data.votesNegative ?? 0),
  }
}

/**
 * Sort one aggregate fetch's failure into the outcome the state machine
 * reads: a `TypeError` is the network (offline), anything else is the API.
 * @param error - The rejection reason
 * @returns {'network' | 'api'} Which failure the caller should surface
 */
export function aggregateFailureKind(
  error: unknown,
): 'network' | 'api' {
  return error instanceof TypeError ? 'network' : 'api'
}
