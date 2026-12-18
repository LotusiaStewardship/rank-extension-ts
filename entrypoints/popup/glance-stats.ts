/**
 * The glance's stats fetch (DEV-632).
 *
 * The RANK API answers the wallet summary request with 401 plus a
 * `WWW-Authenticate: BlockDataSig` challenge when the stored authorization
 * header is stale. This composition runs the one retry round the stats
 * auth (DEV-559) defines: answer the challenge with a freshly signed
 * header, retry once, and hand the popup either the summary or a failure
 * it can classify:
 *
 * - resolves with the summary -> the glance renders it (`ready`),
 * - rejects with `TypeError` -> the network failed (`offline`),
 * - rejects with `StatsChallengeError` -> the API answered but no usable
 *   summary came back (`error`).
 *
 * The challenge parser, the signer, and the fetch itself are injected so
 * this composition stays unit testable without key material, messaging,
 * or a network. Key material rules are unchanged: the signer fetches the
 * WIF from the background over the extension's own channel and the key is
 * never persisted in the popup.
 */
import type { AuthorizationHeader } from '@/entrypoints/background/modules/instance'
import type { BlockDataSig } from '@/entrypoints/background/stores/instance'
import { authorizedFetch } from '@/utils/functions'
import { statsAuthorizationHeader } from './stats-auth'
import type { StatsSigner } from './stats-auth'
import type { GlanceStats } from './glance'

/** A 401 whose challenge could not be answered, or a retry that failed again */
export class StatsChallengeError extends Error {}

export type GlanceStatsDeps = {
  /** The wallet summary endpoint URL (`statsSummaryUrl` builds it) */
  url: string
  /** The stored authorization header, reused until the API rejects it */
  authorizationHeader: string
  /** The mined instance id, signed into the fresh header */
  instanceId: string
  /** The wallet's script payload, signed into the fresh header */
  scriptPayload: string
  /** Signs the challenge payload with the wallet signing key */
  sign: StatsSigner
  /**
   * Read the BlockDataSig challenge from a 401's response headers; null
   * when the response carries no answerable challenge. Production passes
   * `InstanceTools.parseAuthenticateHeader` over the WWW-Authenticate value.
   */
  parseChallenge: (headers: Headers) => BlockDataSig | null
  /** Persist the freshly built header so the next open reuses it */
  storeAuthorizationHeader?: (header: AuthorizationHeader) => Promise<void>
  /** The JSON fetch; defaults to `authorizedFetch`, injected for tests */
  fetchJson?: (
    url: string,
    headers: Record<'Authorization', AuthorizationHeader>,
  ) => Promise<unknown>
}

/**
 * Fetch the wallet activity summary list, retrying a rejected header once
 * through the BlockDataSig challenge round
 * @param deps - The endpoint, the stored header, and the challenge collaborators
 * @returns The wallet activity summaries; the endpoint always answers an array
 * @throws {TypeError} When the network itself fails: the glance's offline signal
 * @throws {StatsChallengeError} When the API answers but no summary comes back
 */
export const fetchGlanceStats = async (
  deps: GlanceStatsDeps,
): Promise<GlanceStats[]> => {
  const fetchJson = deps.fetchJson ?? authorizedFetch
  const attempt = (header: string) =>
    fetchJson(deps.url, { Authorization: header })
  try {
    return (await attempt(deps.authorizationHeader)) as GlanceStats[]
  } catch (rejection) {
    // the network failing is the offline signal; pass it through untouched
    if (rejection instanceof TypeError) {
      throw rejection
    }
    // authorizedFetch throws the 401 response Headers for the challenge
    // round; any other failure (non-2xx status, bad JSON) is a stats error
    if (
      !rejection ||
      typeof (rejection as Headers).get !== 'function'
    ) {
      throw new StatsChallengeError('authorized stats request failed')
    }
    const challenge = deps.parseChallenge(rejection as Headers)
    if (!challenge) {
      throw new StatsChallengeError(
        'unauthorized stats response carried no answerable challenge',
      )
    }
    const header = await statsAuthorizationHeader(
      challenge,
      deps.instanceId,
      deps.scriptPayload,
      deps.sign,
    )
    await deps.storeAuthorizationHeader?.(header)
    try {
      return (await attempt(header)) as GlanceStats[]
    } catch (retryRejection) {
      if (retryRejection instanceof TypeError) {
        throw retryRejection
      }
      throw new StatsChallengeError('the answered challenge was rejected')
    }
  }
}

/**
 * Map a stats failure to the glance state it renders
 * @param error - The rejection `fetchGlanceStats` produced
 * @returns `offline` for a network failure, `error` for everything else
 */
export const classifyStatsFailure = (error: unknown): 'offline' | 'error' =>
  error instanceof TypeError ? 'offline' : 'error'
