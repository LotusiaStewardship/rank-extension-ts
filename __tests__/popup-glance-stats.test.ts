/**
 * Unit: the glance's stats fetch and its failure classification (DEV-632).
 *
 * entrypoints/popup/glance-stats.ts runs the one BlockDataSig retry
 * round on the wallet summary request. Its contract is what the glance
 * renders: resolve with the summary (`ready`), throw `TypeError` for a
 * network failure (`offline`), throw `StatsChallengeError` when the API
 * answered but no usable summary came back (`error`). The challenge
 * parser, the signer, and the fetch are injected, so the round runs
 * without key material, messaging, or a network.
 */

import { describe, it, expect, vi } from 'vitest'
import {
  fetchGlanceStats,
  classifyStatsFailure,
  StatsChallengeError,
} from '@/entrypoints/popup/glance-stats'
import type { GlanceStatsDeps } from '@/entrypoints/popup/glance-stats'
import { statsAuthPayload } from '@/entrypoints/popup/stats-auth'
import type { BlockDataSig } from '@/entrypoints/background/stores/instance'

const CHALLENGE: BlockDataSig = { blockhash: '11'.repeat(32), blockheight: '123456' }
const INSTANCE_ID = 'ab'.repeat(32)
const SCRIPT_PAYLOAD = 'cd'.repeat(20)
const STORED_HEADER = 'stored-header'
const SUMMARY_ROW = {
  firstSeen: '2026-12-01T00:00:00Z',
  lastSeen: '2026-12-12T00:00:00Z',
  scriptPayload: SCRIPT_PAYLOAD,
  totalSats: '700000000',
  totalVotes: 7,
}
/** The wire shape: the endpoint always answers an array of summaries */
const SUMMARY = [SUMMARY_ROW]

/** A deps object whose collaborators record every round */
function makeDeps(
  responses: Array<Promise<unknown>>,
  overrides: Partial<GlanceStatsDeps> = {},
) {
  const calls: Array<{ authorization: string }> = []
  const fetchJson = vi.fn(async () => {
    const next = responses.shift()
    if (next) {
      return await next
    }
    throw new TypeError('fetch failed: no response queued')
  })
  const signedPayloads: string[] = []
  const parseChallenge = vi.fn((headers: Headers) => {
    const authenticate = headers.get('www-authenticate')
    // the production parser reads the BlockDataSig fields out of the header
    return authenticate?.startsWith('BlockDataSig') ? CHALLENGE : null
  })
  const storeAuthorizationHeader = vi.fn(async () => undefined)
  const deps: GlanceStatsDeps = {
    url: 'https://rank.example.test/api/v1/wallet/summary/x/y',
    authorizationHeader: STORED_HEADER,
    instanceId: INSTANCE_ID,
    scriptPayload: SCRIPT_PAYLOAD,
    sign: (payload: string) => {
      signedPayloads.push(payload)
      return 'sig-value'
    },
    parseChallenge,
    storeAuthorizationHeader,
    fetchJson: async (_url, headers) => {
      calls.push({ authorization: headers.Authorization })
      return await fetchJson()
    },
    ...overrides,
  }
  return { deps, calls, signedPayloads, parseChallenge, storeAuthorizationHeader }
}

/** The 401 rejection authorizedFetch produces: the response Headers object */
const unauthorized = (challenge: string | null) => {
  const headers = new Headers(
    challenge ? { 'www-authenticate': challenge } : {},
  )
  const rejection = Promise.reject(headers)
  // the rejection is the expected flow value; silence the node warning
  rejection.catch(() => undefined)
  return rejection
}

describe('fetchGlanceStats', () => {
  it('returns the summary array on the stored header and never retries', async () => {
    const { deps, calls, parseChallenge, storeAuthorizationHeader } = makeDeps([
      Promise.resolve(SUMMARY),
    ])
    const result = await fetchGlanceStats(deps)
    expect(Array.isArray(result)).toBe(true)
    expect(result).toEqual(SUMMARY)
    expect(calls).toEqual([{ authorization: STORED_HEADER }])
    expect(parseChallenge).not.toHaveBeenCalled()
    expect(storeAuthorizationHeader).not.toHaveBeenCalled()
  })

  it('returns the empty array when the wallet has no activity in the window', async () => {
    const { deps } = makeDeps([Promise.resolve([])])
    await expect(fetchGlanceStats(deps)).resolves.toEqual([])
  })

  it('answers a 401 challenge with a signed header and retries once', async () => {
    const { deps, calls, signedPayloads, storeAuthorizationHeader } = makeDeps([
      unauthorized('BlockDataSig blockhash=aa blockheight=123'),
      Promise.resolve(SUMMARY),
    ])
    await expect(fetchGlanceStats(deps)).resolves.toEqual(SUMMARY)
    expect(calls).toHaveLength(2)
    // the fresh header carries the payload the signer saw, plus the signature
    const payload = statsAuthPayload(CHALLENGE, INSTANCE_ID, SCRIPT_PAYLOAD)
    expect(signedPayloads).toEqual([payload])
    const decoded = Buffer.from(calls[1]!.authorization, 'base64').toString('utf8')
    expect(decoded).toBe(`${payload}:::sig-value`)
    // the fresh header is stored so the next open reuses it
    expect(storeAuthorizationHeader).toHaveBeenCalledWith(calls[1]!.authorization)
  })

  it('fails as a stats error when the 401 carries no answerable challenge', async () => {
    const { deps, calls } = makeDeps([unauthorized(null)])
    await expect(fetchGlanceStats(deps)).rejects.toBeInstanceOf(StatsChallengeError)
    expect(calls).toHaveLength(1)
  })

  it('fails as a stats error when the answered challenge is rejected again', async () => {
    const { deps, calls } = makeDeps([
      unauthorized('BlockDataSig blockhash=aa blockheight=123'),
      unauthorized('BlockDataSig blockhash=bb blockheight=124'),
    ])
    await expect(fetchGlanceStats(deps)).rejects.toBeInstanceOf(StatsChallengeError)
    expect(calls).toHaveLength(2)
  })

  it('fails as a stats error when authorizedFetch rejects with an API error', async () => {
    const apiError = new Error('request failed with status 500')
    const { deps, calls, parseChallenge } = makeDeps([
      Promise.reject(apiError),
    ])
    await expect(fetchGlanceStats(deps)).rejects.toBeInstanceOf(StatsChallengeError)
    expect(calls).toHaveLength(1)
    expect(parseChallenge).not.toHaveBeenCalled()
  })

  it('passes a network failure through untouched as the offline signal', async () => {
    const networkError = new TypeError('fetch failed')
    const { deps, parseChallenge } = makeDeps([Promise.reject(networkError)])
    await expect(fetchGlanceStats(deps)).rejects.toBe(networkError)
    expect(parseChallenge).not.toHaveBeenCalled()
  })

  it('keeps the offline signal when the retry leg loses the network', async () => {
    const networkError = new TypeError('fetch failed')
    const { deps } = makeDeps([
      unauthorized('BlockDataSig blockhash=aa blockheight=123'),
      Promise.reject(networkError),
    ])
    await expect(fetchGlanceStats(deps)).rejects.toBe(networkError)
  })
})

describe('classifyStatsFailure', () => {
  it('maps a network failure to offline', () => {
    expect(classifyStatsFailure(new TypeError('fetch failed'))).toBe('offline')
  })

  it('maps a failed auth round to a stats error', () => {
    expect(classifyStatsFailure(new StatsChallengeError('no challenge'))).toBe('error')
  })

  it('maps anything else to a stats error', () => {
    expect(classifyStatsFailure(new Error('unexpected'))).toBe('error')
    expect(classifyStatsFailure(new Headers())).toBe('error')
  })
})
