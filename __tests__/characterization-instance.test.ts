/**
 * Characterization: instance identity, proof-of-work, and the
 * BlockDataSig authorization header (DEV-556)
 *
 * Two halves of the instance registration surface:
 *
 * newInstance mines an instance id by hashing `runtimeId:startTime:nonce`
 * with SHA-256 until the hex digest has four leading zeroes (difficulty 4,
 * average 65536 rounds). The test freezes Date.now so the nonce and id are
 * deterministic golden vectors; a changed id scheme fails here.
 *
 * InstanceTools builds and reads the challenge headers the RANK API uses:
 * the WWW-Authenticate BlockDataSig challenge (blockhash then blockheight,
 * exactly two parameters) and the base64 Authorization payload
 * `<json>:::<signature>` with a 420-block freshness window.
 *
 * Pinned sharp edges: an 11-digit blockheight is silently truncated to its
 * first 10 digits by the parameter regex; parameter order is positional,
 * so blockheight-before-blockhash fails the hash check; and a garbage
 * Authorization payload throws from JSON.parse rather than returning null.
 *
 * Reference: utils/functions.ts (newInstance), utils/constants.ts (HTTP)
 * Reference: entrypoints/background/modules/instance.ts (InstanceTools)
 */

import { describe, it, expect, afterEach, vi } from 'vitest'
import { newInstance } from '@/utils/functions'
import {
  InstanceTools,
  type AuthenticateHeader,
} from '@/entrypoints/background/modules/instance'
import { createHash } from 'node:crypto'

const FROZEN_MS = 1_765_500_000_000

/**
 * Freeze the clock the way newInstance reads it: Date.now() returns the
 * frozen value while `new Date()` still works (the stubbed global must
 * stay a constructor, because the code calls both).
 */
function freezeClock(): void {
  class FrozenDate extends Date {
    static override now(): number {
      return FROZEN_MS
    }
  }
  vi.stubGlobal('Date', FrozenDate)
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('newInstance proof-of-work', () => {
  it('mines the pinned nonce and id at a frozen clock', async () => {
    freezeClock()
    const instance = await newInstance('test-runtime-id')
    expect(instance.runtimeId).toBe('test-runtime-id')
    expect(instance.startTime).toBe(String(FROZEN_MS))
    expect(instance.nonce).toBe(56662)
    expect(instance.instanceId).toBe(
      '0000f2718e661d06b2726d2bbb383a25f5ac2506b20a43d52deace2ce7220302',
    )
    expect(instance.registered).toBe(false)
    expect(typeof instance.createdAt).toBe('string')
    expect(Number.isNaN(Date.parse(instance.createdAt))).toBe(false)
  })

  it('the mined id is sha256(runtimeId:startTime:nonce) with difficulty-4 leading zeroes', async () => {
    freezeClock()
    const instance = await newInstance('test-runtime-id')
    const recomputed = createHash('sha256')
      .update(`${instance.runtimeId}:${instance.startTime}:${instance.nonce}`)
      .digest('hex')
    expect(instance.instanceId).toBe(recomputed)
    expect(instance.instanceId.startsWith('0000')).toBe(true)
  })

  it('a different runtime id mines a different id', async () => {
    freezeClock()
    const instance = await newInstance('another-runtime-id')
    expect(instance.instanceId).not.toBe(
      '0000f2718e661d06b2726d2bbb383a25f5ac2506b20a43d52deace2ce7220302',
    )
    expect(instance.instanceId.startsWith('0000')).toBe(true)
  })
})

describe('Authorization header build and parse', () => {
  const authDataStr = JSON.stringify({
    blockhash: 'aa'.repeat(32),
    blockheight: '123456',
    instanceId: 'ab'.repeat(32),
    createdAt: '2026-12-12T00:00:00.000Z',
    ts: 1765500000000,
  })

  it('builds base64(<json>:::<signature>)', () => {
    const header = InstanceTools.toAuthorizationHeader(authDataStr, 'sig123')
    const decoded = Buffer.from(header, 'base64').toString('utf8')
    expect(decoded).toBe(`${authDataStr}:::sig123`)
  })

  it('the built header does NOT round-trip: the parser expects the raw :::-joined form', () => {
    // Pinned sharp edge: toAuthorizationHeader base64-encodes the whole
    // payload, so the ':::' delimiter never appears in what the parser
    // receives, and parseAuthorizationHeader returns null on a real
    // built header. The parse path only works on the raw pre-base64 form.
    const header = InstanceTools.toAuthorizationHeader(authDataStr, 'sig123')
    expect(
      InstanceTools.parseAuthorizationHeader(`Authorization ${header}`),
    ).toBeNull()
  })

  it('parses the raw :::-joined payload (no base64)', () => {
    const parsed = InstanceTools.parseAuthorizationHeader(
      `Authorization ${authDataStr}:::sig123`,
    )
    expect(parsed).toEqual(JSON.parse(authDataStr))
  })

  it('rejects a non-Authorization prefix', () => {
    const header = InstanceTools.toAuthorizationHeader(authDataStr, 'sig123')
    expect(
      InstanceTools.parseAuthorizationHeader(`WWW-Authenticate ${header}`),
    ).toBeNull()
  })

  it('a payload without a signature half is rejected', () => {
    const encoded = Buffer.from(authDataStr).toString('base64')
    expect(
      InstanceTools.parseAuthorizationHeader(`Authorization ${encoded}`),
    ).toBeNull()
  })

  it('a raw non-JSON payload throws from JSON.parse (no guard)', () => {
    expect(() =>
      InstanceTools.parseAuthorizationHeader('Authorization not-json:::sig'),
    ).toThrow()
  })
})

describe('WWW-Authenticate challenge parse (BlockDataSig)', () => {
  const HASH = '11'.repeat(32)

  it('parses blockhash then blockheight', () => {
    const challenge: AuthenticateHeader = `BlockDataSig blockhash=${HASH} blockheight=123456`
    expect(InstanceTools.parseAuthenticateHeader(challenge)).toEqual({
      blockhash: HASH,
      blockheight: '123456',
    })
  })

  it('requires exactly two parameters', () => {
    expect(
      InstanceTools.parseAuthenticateHeader(`BlockDataSig blockhash=${HASH}`),
    ).toBeNull()
    expect(
      InstanceTools.parseAuthenticateHeader(
        `BlockDataSig blockhash=${HASH} blockheight=1 blockheight=2`,
      ),
    ).toBeNull()
  })

  it('a non-hex or short blockhash is rejected', () => {
    expect(
      InstanceTools.parseAuthenticateHeader(
        `BlockDataSig blockhash=${'zz'.repeat(32)} blockheight=1`,
      ),
    ).toBeNull()
    expect(
      InstanceTools.parseAuthenticateHeader(
        `BlockDataSig blockhash=${'ab'.repeat(31)} blockheight=1`,
      ),
    ).toBeNull()
  })

  it('a non-numeric blockheight is rejected', () => {
    expect(
      InstanceTools.parseAuthenticateHeader(
        `BlockDataSig blockhash=${HASH} blockheight=notanumber`,
      ),
    ).toBeNull()
  })

  it('parameter order is positional: height before hash fails the hash check', () => {
    expect(
      InstanceTools.parseAuthenticateHeader(
        `BlockDataSig blockheight=123456 blockhash=${HASH}`,
      ),
    ).toBeNull()
  })

  it('an 11-digit blockheight is silently truncated to its first 10 digits', () => {
    // The parameter regex matches \d{1,10}, so the first ten digits become
    // the height and the trailing digit is dropped without any error.
    const parsed = InstanceTools.parseAuthenticateHeader(
      `BlockDataSig blockhash=${HASH} blockheight=12345678901`,
    )
    expect(parsed).toEqual({ blockhash: HASH, blockheight: '1234567890' })
  })

  it('an unknown scheme is rejected', () => {
    const bearer = `Bearer blockhash=${HASH} blockheight=123456` as AuthenticateHeader
    expect(InstanceTools.parseAuthenticateHeader(bearer)).toBeNull()
  })
})

describe('authorization expiry (420-block TTL)', () => {
  const blockDataSig = { blockhash: '22'.repeat(32), blockheight: '100' }

  it('is fresh at exactly 420 blocks behind the tip', () => {
    expect(
      InstanceTools.isAuthorizationExpired(blockDataSig, {
        tipHeight: 520,
        tipHash: 'tip',
      }),
    ).toBe(false)
  })

  it('is expired one block past the window', () => {
    expect(
      InstanceTools.isAuthorizationExpired(blockDataSig, {
        tipHeight: 521,
        tipHash: 'tip',
      }),
    ).toBe(true)
  })

  it('a future height relative to the tip is never expired', () => {
    expect(
      InstanceTools.isAuthorizationExpired(blockDataSig, {
        tipHeight: 90,
        tipHash: 'tip',
      }),
    ).toBe(false)
  })
})

describe('BlockDataSig validation', () => {
  it('accepts a sha256 hash plus numeric height', () => {
    expect(
      InstanceTools.isValidBlockData({
        blockhash: '33'.repeat(32),
        blockheight: '123',
      }),
    ).toBe(true)
  })

  it('rejects a broken hash or non-numeric height', () => {
    expect(
      InstanceTools.isValidBlockData({
        blockhash: 'short',
        blockheight: '123',
      }),
    ).toBe(false)
    expect(
      InstanceTools.isValidBlockData({
        blockhash: '33'.repeat(32),
        blockheight: 'notanumber',
      }),
    ).toBe(false)
  })
})
