/**
 * Unit: the BlockDataSig stats auth composition (DEV-559)
 *
 * entrypoints/popup/stats-auth.ts composes the challenge payload and the
 * base64 Authorization header the Home page sends to the RANK API after a
 * 401. The payload field order (instanceId, scriptPayload, blockhash,
 * blockheight) is what the API parses; the signer is injected, and the
 * test signer records the exact payload string it was handed so a drift
 * between signed bytes and sent bytes fails here.
 */

import { describe, it, expect } from 'vitest'
import {
  statsAuthPayload,
  statsAuthorizationHeader,
} from '@/entrypoints/popup/stats-auth'
import { InstanceTools } from '@/entrypoints/background/modules/instance'

const BLOCK_DATA = { blockhash: '11'.repeat(32), blockheight: '123456' }
const INSTANCE_ID = 'ab'.repeat(32)
const SCRIPT_PAYLOAD = 'cd'.repeat(20)

describe('statsAuthPayload', () => {
  it('carries instanceId, scriptPayload, and the challenge data in order', () => {
    const payload = statsAuthPayload(BLOCK_DATA, INSTANCE_ID, SCRIPT_PAYLOAD)
    expect(JSON.parse(payload)).toEqual({
      instanceId: INSTANCE_ID,
      scriptPayload: SCRIPT_PAYLOAD,
      blockhash: BLOCK_DATA.blockhash,
      blockheight: BLOCK_DATA.blockheight,
    })
    // The API reads the fields positionally in this order.
    expect(Object.keys(JSON.parse(payload))).toEqual([
      'instanceId',
      'scriptPayload',
      'blockhash',
      'blockheight',
    ])
  })
})

describe('statsAuthorizationHeader', () => {
  it('signs the exact payload string and encodes payload plus signature', async () => {
    const signedPayloads: string[] = []
    const header = await statsAuthorizationHeader(
      BLOCK_DATA,
      INSTANCE_ID,
      SCRIPT_PAYLOAD,
      payload => {
        signedPayloads.push(payload)
        return 'signature-value'
      },
    )
    // The signer saw the payload the header carries, not a rebuilt copy.
    const payload = statsAuthPayload(BLOCK_DATA, INSTANCE_ID, SCRIPT_PAYLOAD)
    expect(signedPayloads).toEqual([payload])
    // The header is the base64 wire form, and it round-trips through the
    // parser the instance module owns.
    const decoded = Buffer.from(header, 'base64').toString('utf8')
    expect(decoded).toBe(`${payload}:::signature-value`)
    const parsed = InstanceTools.parseAuthorizationHeader(
      `Authorization ${header}`,
    )
    expect(parsed).toEqual(JSON.parse(payload))
  })
})
