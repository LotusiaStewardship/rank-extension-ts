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
 * `<json>:::<signature>` with a 420-block freshness window. The parser
 * decodes the builder's base64 form, so a built header round-trips (DEV-559;
 * v1's parser read the raw pre-base64 form and could never parse a real
 * header). The wire form is unchanged from v1.
 *
 * Pinned sharp edges: parameter order is positional, so
 * blockheight-before-blockhash fails the hash check; a height beyond the
 * safe-integer range fails closed instead of being mangled; and an
 * Authorization payload whose data half is non-JSON throws from JSON.parse
 * rather than returning null.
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

  it('round-trips: the parser decodes what the builder encoded (DEV-559 fix)', () => {
    // Former pinned sharp edge: v1's parser read the raw pre-base64 form, so
    // a real built header could never be parsed back. The fix decodes the
    // base64 payload before splitting on the delimiter; the wire form is
    // unchanged, so what reaches the API is byte-identical to v1.
    const header = InstanceTools.toAuthorizationHeader(authDataStr, 'sig123')
    expect(
      InstanceTools.parseAuthorizationHeader(`Authorization ${header}`),
    ).toEqual(JSON.parse(authDataStr))
  })

  it('rejects the raw :::-joined payload (the parser reads only the base64 wire form)', () => {
    // The base64 decoder is lenient, but the raw form carries no delimiter in
    // decodable form, so the raw pre-base64 shape does not parse.
    expect(
      InstanceTools.parseAuthorizationHeader(
        `Authorization ${authDataStr}:::sig123`,
      ),
    ).toBeNull()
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

  it('a payload whose data half is not JSON throws from JSON.parse (no guard)', () => {
    // Carried v1 behavior: a decoded payload that carries the delimiter but
    // has non-JSON on the data side is not converted to null, it throws.
    const encoded = Buffer.from('not-json:::sig').toString('base64')
    expect(() =>
      InstanceTools.parseAuthorizationHeader(`Authorization ${encoded}`),
    ).toThrow()
  })

  it('garbage that decodes without the delimiter is rejected, not thrown', () => {
    // A payload that is not base64 at all decodes to bytes without the
    // delimiter, so the signature half is missing and the parse returns null.
    expect(
      InstanceTools.parseAuthorizationHeader('Authorization not-json:::sig'),
    ).toBeNull()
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

  it('an 11-digit blockheight parses in full (DEV-559 fix)', () => {
    // Former pinned sharp edge: the parameter regex matched \d{1,10}, so the
    // first ten digits became the height and the trailing digit was dropped
    // without any error. The digit run is now matched in full.
    const parsed = InstanceTools.parseAuthenticateHeader(
      `BlockDataSig blockhash=${HASH} blockheight=12345678901`,
    )
    expect(parsed).toEqual({ blockhash: HASH, blockheight: '12345678901' })
  })

  it('a height beyond the safe-integer range is rejected, not truncated', () => {
    expect(
      InstanceTools.parseAuthenticateHeader(
        `BlockDataSig blockhash=${HASH} blockheight=${'9'.repeat(20)}`,
      ),
    ).toBeNull()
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
        tipTimestamp: 0,
        medianTimestamp: 0,
      }),
    ).toBe(false)
  })

  it('is expired one block past the window', () => {
    expect(
      InstanceTools.isAuthorizationExpired(blockDataSig, {
        tipHeight: 521,
        tipHash: 'tip',
        tipTimestamp: 0,
        medianTimestamp: 0,
      }),
    ).toBe(true)
  })

  it('a future height relative to the tip is never expired', () => {
    expect(
      InstanceTools.isAuthorizationExpired(blockDataSig, {
        tipHeight: 90,
        tipHash: 'tip',
        tipTimestamp: 0,
        medianTimestamp: 0,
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
