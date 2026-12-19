/**
 * Unit: the twitter content script's RANK API response reader.
 *
 * A non-2xx status, an error body, and a non-JSON body are errors, never
 * a neutral ranking; callers keep their prior cached value on an error.
 */

import { describe, it, expect, vi } from 'vitest'
import { readRankApiResponse } from '@/entrypoints/twitter.content/strip'

describe('readRankApiResponse', () => {
  it('returns the parsed body for a successful JSON response', async () => {
    const body = { platform: 'twitter', profileId: 'alice', ranking: '10' }
    const json = vi.fn(async () => body)
    await expect(
      readRankApiResponse<typeof body>({ ok: true, status: 200, json }),
    ).resolves.toEqual(body)
  })

  it('throws on a non-2xx status instead of parsing its body as a ranking', async () => {
    const json = vi.fn(async () => ({ error: 'not found' }))
    await expect(
      readRankApiResponse({ ok: false, status: 404, json }),
    ).rejects.toThrow('RANK API request failed with status 404')
    expect(json).not.toHaveBeenCalled()
  })

  it('throws on an error body for a neutral-looking 200 response', async () => {
    const json = vi.fn(async () => ({ error: 'profile not found' }))
    await expect(
      readRankApiResponse({ ok: true, status: 200, json }),
    ).rejects.toThrow('profile not found')
  })

  it('propagates a non-JSON body failure', async () => {
    const json = vi.fn(async () => {
      throw new SyntaxError('Unexpected token < in JSON')
    })
    await expect(
      readRankApiResponse({ ok: true, status: 200, json }),
    ).rejects.toBeInstanceOf(SyntaxError)
  })
})
