/**
 * Unit: authorizedFetch, the wrapper the Home page's stats flow uses (DEV-559)
 *
 * On success it returns the response body; on 401 it throws the response
 * Headers object so the caller can read the WWW-Authenticate BlockDataSig
 * challenge from the rejection. That throw contract is what the popup's
 * challenge/retry loop is built on.
 */

import { describe, it, expect, afterEach, vi } from 'vitest'
import { authorizedFetch } from '@/utils/functions'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('authorizedFetch', () => {
  it('returns the response body on success', async () => {
    const json = vi.fn(async () => ({ ok: true }))
    const fetch = vi.fn(async () => ({ ok: true, status: 200, json }))
    vi.stubGlobal('fetch', fetch)
    await expect(
      authorizedFetch('https://example.test/api/v1/thing', {
        Authorization: 'header-value',
      }),
    ).resolves.toEqual({ ok: true })
    expect(fetch).toHaveBeenCalledWith('https://example.test/api/v1/thing', {
      headers: { Authorization: 'header-value' },
      method: 'GET',
    })
  })

  it('throws the response headers on 401 so the caller can read the challenge', async () => {
    const headers = new Headers({
      'www-authenticate': 'BlockDataSig blockhash=aa blockheight=1',
    })
    const fetch = vi.fn(async () => ({ ok: false, status: 401, headers }))
    vi.stubGlobal('fetch', fetch)
    await expect(
      authorizedFetch('https://example.test/api/v1/thing', {
        Authorization: 'header-value',
      }),
    ).rejects.toBe(headers)
  })

  it('rejects a non-2xx response instead of returning its body', async () => {
    const json = vi.fn(async () => ({ error: 'server down' }))
    const fetch = vi.fn(async () => ({ ok: false, status: 503, json }))
    vi.stubGlobal('fetch', fetch)
    await expect(
      authorizedFetch('https://example.test/api/v1/thing', {
        Authorization: 'header-value',
      }),
    ).rejects.toThrow('request failed with status 503')
    expect(json).not.toHaveBeenCalled()
  })

  it('rejects a non-JSON success body', async () => {
    const json = vi.fn(async () => {
      throw new SyntaxError('Unexpected token < in JSON')
    })
    const fetch = vi.fn(async () => ({ ok: true, status: 200, json }))
    vi.stubGlobal('fetch', fetch)
    await expect(
      authorizedFetch('https://example.test/api/v1/thing', {
        Authorization: 'header-value',
      }),
    ).rejects.toBeInstanceOf(SyntaxError)
    expect(json).toHaveBeenCalledOnce()
  })
})
