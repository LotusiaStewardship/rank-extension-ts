/**
 * The extension side of the dashboard-extension protocol (ADR-0011,
 * DEV-533).
 *
 * These tests drive the pure protocol module
 * (utils/extension-protocol.ts) and pin the refusal matrix the
 * handshake depends on: envelope rules, channel pinning, two-way origin
 * validation, the nonce ledger, heartbeat constants, and the forgery
 * cases. The structural rule the whole design rests on: the discovery
 * (postMessage) handler can emit nothing but a hello-ack, so a
 * connect-ack over postMessage is a forgery tell and is dropped; the
 * connect proof only exists on the authenticated channel, behind the
 * sender-origin gate.
 *
 * Reference: rank-dashboard/docs/specs/extension-protocol.md
 * Reference: rank-dashboard/docs/adr/0011-dashboard-extension-protocol.md
 * Reference: utils/extension-protocol.ts
 */

import { describe, it, expect } from 'vitest'
import {
  ADVERTISED_CAPABILITIES,
  CAPABILITY_REVEAL,
  CAPABILITY_VOTE,
  DASHBOARD_DEV_ORIGIN,
  DASHBOARD_ORIGIN,
  HEARTBEAT_INTERVAL_MS,
  HEARTBEAT_TIMEOUT_MS,
  NONCE_TTL_MS,
  PROTOCOL_VERSION,
  NonceLedger,
  buildConnectAck,
  buildError,
  buildHeartbeat,
  buildHelloAck,
  buildState,
  envelopeChannel,
  handleAuthFrame,
  handleDiscoveryEvent,
  handleExternalMessage,
  isDashboardOrigin,
  isDashboardSenderUrl,
  isEnvelope,
  isValidNonce,
  parseFrame,
  type ProtocolEnvelope,
  type ProtocolIdentity,
} from '@/utils/extension-protocol'

// ─── Fixtures ───────────────────────────────────────────────────────────

const IDENTITY: ProtocolIdentity = {
  extensionVersion: '1.4.0-beta',
  capabilities: [CAPABILITY_VOTE],
}

const PROD_PAGE_URL = 'https://web.lotusia.org/'
const DEV_PAGE_URL = 'http://localhost:3000/'
const FOREIGN_PAGE_URL = 'https://evil.example/page'
const NOW = 1_000_000

function helloFrame(nonce = 'probe-1'): ProtocolEnvelope {
  return { v: 1, type: 'hello', nonce, payload: { requestedVersion: 1 } }
}

function connectFrame(nonce = 'connect-1'): ProtocolEnvelope {
  return { v: 1, type: 'connect', nonce, payload: { requestedVersion: 1 } }
}

function errorPayloadOf(frame: ProtocolEnvelope): {
  code: string
  message: string
} {
  return frame.payload as unknown as { code: string; message: string }
}

// ─── Envelope rules ─────────────────────────────────────────────────────

describe('isEnvelope', () => {
  it('accepts a valid frame on major 1', () => {
    expect(isEnvelope(helloFrame())).toBe(true)
    expect(isEnvelope(connectFrame())).toBe(true)
  })

  it('rejects anything that is not an object', () => {
    expect(isEnvelope(null)).toBe(false)
    expect(isEnvelope('hello')).toBe(false)
    expect(isEnvelope(42)).toBe(false)
    expect(isEnvelope(true)).toBe(false)
    expect(isEnvelope(undefined)).toBe(false)
  })

  it('rejects an array at the root, even with envelope properties attached', () => {
    const forged = [] as unknown as Record<string, unknown>
    forged.v = 1
    forged.type = 'hello'
    forged.nonce = 'n1'
    forged.payload = {}
    expect(isEnvelope(forged)).toBe(false)
    expect(parseFrame(forged)).toEqual({ ok: false, code: 'bad-envelope' })
  })

  it('rejects a non-integer or string v as a bad envelope', () => {
    expect(isEnvelope({ ...helloFrame(), v: '1' })).toBe(false)
    expect(isEnvelope({ ...helloFrame(), v: 1.5 })).toBe(false)
  })

  it('rejects another major as unsupported, not malformed', () => {
    const frame = { ...helloFrame(), v: 2 }
    expect(isEnvelope(frame)).toBe(false)
    expect(parseFrame(frame)).toEqual({ ok: false, code: 'unsupported-version' })
  })

  it('rejects unknown and misspelled types', () => {
    expect(isEnvelope({ ...helloFrame(), type: 'tick' })).toBe(false)
    expect(isEnvelope({ ...helloFrame(), type: 'HELLO' })).toBe(false)
  })

  it('rejects nonces outside the 1 to 128 char alnum-dash pattern', () => {
    expect(isEnvelope({ ...helloFrame(), nonce: '' })).toBe(false)
    expect(isEnvelope({ ...helloFrame(), nonce: 'a'.repeat(129) })).toBe(false)
    expect(isEnvelope({ ...helloFrame(), nonce: 'bad nonce' })).toBe(false)
    expect(isEnvelope({ ...helloFrame(), nonce: 'naïve' })).toBe(false)
    expect(isEnvelope({ ...helloFrame(), nonce: 7 })).toBe(false)
    expect(isEnvelope({ ...helloFrame(), nonce: 'a'.repeat(128) })).toBe(true)
  })

  it('rejects a payload that is missing or not a plain object', () => {
    expect(isEnvelope({ v: 1, type: 'hello', nonce: 'n1' })).toBe(false)
    expect(
      isEnvelope({ v: 1, type: 'hello', nonce: 'n1', payload: null }),
    ).toBe(false)
    expect(
      isEnvelope({ v: 1, type: 'hello', nonce: 'n1', payload: [] }),
    ).toBe(false)
    expect(
      isEnvelope({ v: 1, type: 'hello', nonce: 'n1', payload: 'empty' }),
    ).toBe(false)
  })
})

// ─── Channel pinning ────────────────────────────────────────────────────

describe('envelopeChannel', () => {
  it('pins hello and hello-ack to the discovery channel', () => {
    expect(envelopeChannel('hello')).toBe('discovery')
    expect(envelopeChannel('hello-ack')).toBe('discovery')
  })

  it('pins every other type to the authenticated channel', () => {
    expect(envelopeChannel('connect')).toBe('authenticated')
    expect(envelopeChannel('connect-ack')).toBe('authenticated')
    expect(envelopeChannel('heartbeat')).toBe('authenticated')
    expect(envelopeChannel('state')).toBe('authenticated')
    expect(envelopeChannel('error')).toBe('authenticated')
  })
})

// ─── Two-way origin validation (extension half) ─────────────────────────

describe('isDashboardOrigin and isDashboardSenderUrl', () => {
  it('accepts the production and dev dashboard origins, exactly', () => {
    expect(isDashboardOrigin(DASHBOARD_ORIGIN)).toBe(true)
    expect(isDashboardOrigin(DASHBOARD_DEV_ORIGIN)).toBe(true)
    expect(isDashboardSenderUrl(PROD_PAGE_URL)).toBe(true)
    expect(isDashboardSenderUrl(DEV_PAGE_URL)).toBe(true)
  })

  it('refuses lookalike origins: subdomain spoof, scheme swap, trailing slash', () => {
    expect(isDashboardOrigin('https://web.lotusia.org.evil.com')).toBe(false)
    expect(isDashboardOrigin('http://web.lotusia.org')).toBe(false)
    expect(isDashboardOrigin('https://web.lotusia.org/')).toBe(false)
    expect(isDashboardSenderUrl('https://web.lotusia.org.evil.com/x')).toBe(
      false,
    )
    expect(isDashboardSenderUrl('http://web.lotusia.org/x')).toBe(false)
  })

  it('refuses a missing, empty, or unparseable sender URL', () => {
    expect(isDashboardSenderUrl(undefined)).toBe(false)
    expect(isDashboardSenderUrl(null)).toBe(false)
    expect(isDashboardSenderUrl('')).toBe(false)
    expect(isDashboardSenderUrl('not a url')).toBe(false)
    expect(isDashboardOrigin('')).toBe(false)
    expect(isDashboardOrigin(undefined)).toBe(false)
  })

  it('pins the constants the manifest and the spec quote', () => {
    expect(DASHBOARD_ORIGIN).toBe('https://web.lotusia.org')
    expect(DASHBOARD_DEV_ORIGIN).toBe('http://localhost:3000')
    expect(PROTOCOL_VERSION).toBe(1)
    expect(NONCE_TTL_MS).toBe(30_000)
  })
})

// ─── Nonce ledger (replay refusal) ──────────────────────────────────────

describe('NonceLedger', () => {
  it('consumes a nonce once: first sight true, immediate replay refused', () => {
    const ledger = new NonceLedger()
    expect(ledger.consume('connect-1', NOW)).toBe(true)
    expect(ledger.consume('connect-1', NOW)).toBe(false)
  })

  it('accepts a different nonce after a replay was refused', () => {
    const ledger = new NonceLedger()
    ledger.consume('connect-1', NOW)
    expect(ledger.consume('connect-2', NOW)).toBe(true)
  })

  it('prunes records older than the TTL: the replay window is the TTL', () => {
    const ledger = new NonceLedger(undefined, 100)
    ledger.consume('connect-1', 0)
    // Still inside the window: the replay is refused.
    expect(ledger.consume('connect-1', 100)).toBe(false)
    // Past the window the record is pruned and the nonce is consumed again.
    // The page's own outstanding-request ledger stays the primary replay
    // defence; this ledger is the second gate.
    expect(ledger.consume('connect-1', 101)).toBe(true)
  })

  it('issues fresh, valid, distinct nonces for outgoing frames', () => {
    let counter = 0
    const ledger = new NonceLedger(() => `issued-${++counter}`)
    const first = ledger.issue()
    const second = ledger.issue()
    expect(first).toBe('issued-1')
    expect(second).toBe('issued-2')
    expect(isValidNonce(first)).toBe(true)
  })

  it('the default generator produces a usable nonce', () => {
    const ledger = new NonceLedger()
    expect(isValidNonce(ledger.issue())).toBe(true)
  })
})

// ─── Heartbeat ──────────────────────────────────────────────────────────

describe('heartbeat constants and builder', () => {
  it('beats every 15 seconds; three missed intervals (45 s) demote the page', () => {
    expect(HEARTBEAT_INTERVAL_MS).toBe(15_000)
    expect(HEARTBEAT_TIMEOUT_MS).toBe(45_000)
  })

  it('buildHeartbeat carries the sender clock as sentAt', () => {
    const frame = buildHeartbeat('hb-1', 987_654)
    expect(isEnvelope(frame)).toBe(true)
    expect(frame.type).toBe('heartbeat')
    expect(frame.nonce).toBe('hb-1')
    expect(frame.payload).toEqual({ sentAt: 987_654 })
  })
})

// ─── Envelope builders ──────────────────────────────────────────────────

describe('envelope builders', () => {
  it('hello-ack echoes the probe nonce and carries version and display version', () => {
    const frame = buildHelloAck('probe-1', IDENTITY)
    expect(isEnvelope(frame)).toBe(true)
    expect(frame.v).toBe(1)
    expect(frame.type).toBe('hello-ack')
    expect(frame.nonce).toBe('probe-1')
    expect(frame.payload).toEqual({
      protocolVersion: 1,
      extensionVersion: '1.4.0-beta',
    })
  })

  it('connect-ack is the capability proof: version, display version, and the vote flag', () => {
    const frame = buildConnectAck('connect-1', IDENTITY)
    expect(isEnvelope(frame)).toBe(true)
    expect(frame.type).toBe('connect-ack')
    expect(frame.payload).toEqual({
      protocolVersion: 1,
      extensionVersion: '1.4.0-beta',
      capabilities: ['vote'],
    })
  })

  it('connect-ack copies the capability list: mutating the frame cannot change the advertised set', () => {
    const frame = buildConnectAck('connect-1', IDENTITY)
    ;(frame.payload['capabilities'] as string[]).push('forged')
    expect(ADVERTISED_CAPABILITIES).toEqual(['vote'])
  })

  it('state carries version and flags, the post-connect update shape', () => {
    const frame = buildState('state-1', IDENTITY)
    expect(isEnvelope(frame)).toBe(true)
    expect(frame.type).toBe('state')
    expect(frame.payload).toEqual({
      extensionVersion: '1.4.0-beta',
      capabilities: ['vote'],
    })
  })

  it('error carries the spec code and a message', () => {
    const frame = buildError('n1', 'bad-nonce', 'replay')
    expect(isEnvelope(frame)).toBe(true)
    expect(frame.type).toBe('error')
    expect(frame.payload).toEqual({ code: 'bad-nonce', message: 'replay' })
  })
})

// ─── Capabilities ───────────────────────────────────────────────────────

describe('advertised capabilities', () => {
  it('advertises vote only; reveal stays reserved at v1', () => {
    expect(ADVERTISED_CAPABILITIES).toEqual(['vote'])
    expect(CAPABILITY_VOTE).toBe('vote')
    expect(CAPABILITY_REVEAL).toBe('reveal')
    expect(ADVERTISED_CAPABILITIES).not.toContain(CAPABILITY_REVEAL)
  })
})

// ─── Discovery responder: forgery and refusal cases ─────────────────────

describe('handleDiscoveryEvent (postMessage, presence only)', () => {
  it('answers a valid hello from the production origin with a hello-ack', () => {
    const reply = handleDiscoveryEvent(DASHBOARD_ORIGIN, helloFrame(), IDENTITY)
    expect(reply).not.toBeNull()
    const ack = buildHelloAck('probe-1', IDENTITY)
    expect(reply).toEqual(ack)
  })

  it('answers a valid hello from the dev origin too (the live test origin)', () => {
    const reply = handleDiscoveryEvent(
      DASHBOARD_DEV_ORIGIN,
      helloFrame(),
      IDENTITY,
    )
    expect(reply?.type).toBe('hello-ack')
    expect(reply?.nonce).toBe('probe-1')
  })

  it('FORGERY TELL: a connect-ack posted into the page is dropped, never honoured', () => {
    const forged = buildConnectAck('forged-1', IDENTITY)
    expect(
      handleDiscoveryEvent(DASHBOARD_ORIGIN, forged, IDENTITY),
    ).toBeNull()
  })

  it('every authenticated-typed frame over postMessage is dropped without a reply', () => {
    expect(
      handleDiscoveryEvent(DASHBOARD_ORIGIN, connectFrame(), IDENTITY),
    ).toBeNull()
    expect(
      handleDiscoveryEvent(DASHBOARD_ORIGIN, buildHeartbeat('hb-1', NOW), IDENTITY),
    ).toBeNull()
    expect(
      handleDiscoveryEvent(DASHBOARD_ORIGIN, buildState('s1', IDENTITY), IDENTITY),
    ).toBeNull()
  })

  it('a reflected hello-ack (our own echo) is not honoured again', () => {
    const ack = buildHelloAck('probe-1', IDENTITY)
    expect(handleDiscoveryEvent(DASHBOARD_ORIGIN, ack, IDENTITY)).toBeNull()
  })

  it('a malformed envelope is dropped silently', () => {
    expect(handleDiscoveryEvent(DASHBOARD_ORIGIN, 'garbage', IDENTITY)).toBeNull()
    expect(
      handleDiscoveryEvent(
        DASHBOARD_ORIGIN,
        { v: 1, type: 'hello', nonce: 'bad nonce', payload: {} },
        IDENTITY,
      ),
    ).toBeNull()
  })

  it('a well-formed frame on another major is answered with unsupported-version', () => {
    const reply = handleDiscoveryEvent(
      DASHBOARD_ORIGIN,
      { ...helloFrame(), v: 2 },
      IDENTITY,
    )
    expect(reply?.type).toBe('error')
    expect(reply?.nonce).toBe('probe-1')
    expect(errorPayloadOf(reply!).code).toBe('unsupported-version')
  })

  it('a hello requesting another major is answered with unsupported-version', () => {
    const frame = helloFrame('probe-2')
    frame.payload = { requestedVersion: 2 }
    const reply = handleDiscoveryEvent(DASHBOARD_ORIGIN, frame, IDENTITY)
    expect(reply?.type).toBe('error')
    expect(reply?.nonce).toBe('probe-2')
    expect(errorPayloadOf(reply!).code).toBe('unsupported-version')
  })

  it('a hello with no requestedVersion still proves presence', () => {
    const frame = helloFrame()
    frame.payload = {}
    const reply = handleDiscoveryEvent(DASHBOARD_ORIGIN, frame, IDENTITY)
    expect(reply?.type).toBe('hello-ack')
  })

  it('a foreign origin gets no reply at all, even for a perfect hello', () => {
    expect(
      handleDiscoveryEvent('https://evil.example', helloFrame(), IDENTITY),
    ).toBeNull()
    expect(handleDiscoveryEvent('', helloFrame(), IDENTITY)).toBeNull()
  })

  it('an unsupported-version frame with an unusable nonce gets a fresh reply nonce', () => {
    const frame = { ...helloFrame('bad nonce'), v: 2 }
    const reply = handleDiscoveryEvent(
      DASHBOARD_ORIGIN,
      frame,
      IDENTITY,
      () => 'fresh-1',
    )
    expect(reply?.type).toBe('error')
    expect(reply?.nonce).toBe('fresh-1')
    expect(errorPayloadOf(reply!).code).toBe('unsupported-version')
  })
})

// ─── Authenticated handler: connect proof and refusals ──────────────────

describe('handleExternalMessage (chrome.runtime, the connect proof)', () => {
  it('answers a connect from the production origin with the connect-ack proof', () => {
    const reply = handleExternalMessage(
      PROD_PAGE_URL,
      connectFrame(),
      new NonceLedger(),
      NOW,
      IDENTITY,
    )
    expect(reply).toEqual(buildConnectAck('connect-1', IDENTITY))
    expect(reply?.payload).toEqual({
      protocolVersion: 1,
      extensionVersion: '1.4.0-beta',
      capabilities: ['vote'],
    })
  })

  it('answers a connect from the dev origin too (the live test origin)', () => {
    const reply = handleExternalMessage(
      DEV_PAGE_URL,
      connectFrame('connect-dev'),
      new NonceLedger(),
      NOW,
      IDENTITY,
    )
    expect(reply?.type).toBe('connect-ack')
    expect(reply?.nonce).toBe('connect-dev')
  })

  it('WRONG-ORIGIN REFUSAL: a foreign sender gets no reply, silently', () => {
    const ledger = new NonceLedger()
    expect(
      handleExternalMessage(
        FOREIGN_PAGE_URL,
        connectFrame(),
        ledger,
        NOW,
        IDENTITY,
      ),
    ).toBeNull()
    // The refused frame consumed nothing: the ledger stays clean.
    expect(
      handleExternalMessage(
        FOREIGN_PAGE_URL,
        connectFrame('connect-1'),
        ledger,
        NOW,
        IDENTITY,
      ),
    ).toBeNull()
  })

  it('WRONG-ORIGIN REFUSAL: missing, empty, or unparseable sender URLs are refused', () => {
    const ledger = new NonceLedger()
    expect(
      handleExternalMessage(undefined, connectFrame(), ledger, NOW, IDENTITY),
    ).toBeNull()
    expect(
      handleExternalMessage('', connectFrame(), ledger, NOW, IDENTITY),
    ).toBeNull()
    expect(
      handleExternalMessage('not a url', connectFrame(), ledger, NOW, IDENTITY),
    ).toBeNull()
  })

  it('REPLAY REFUSAL: the same connect nonce is refused on the second attempt', () => {
    const ledger = new NonceLedger()
    const first = handleExternalMessage(
      PROD_PAGE_URL,
      connectFrame('connect-1'),
      ledger,
      NOW,
      IDENTITY,
    )
    expect(first?.type).toBe('connect-ack')
    const replay = handleExternalMessage(
      PROD_PAGE_URL,
      connectFrame('connect-1'),
      ledger,
      NOW + 1,
      IDENTITY,
    )
    expect(replay?.type).toBe('error')
    expect(replay?.nonce).toBe('connect-1')
    expect(errorPayloadOf(replay!).code).toBe('bad-nonce')
  })

  it('a replay from a different origin still cannot consume the nonce', () => {
    const ledger = new NonceLedger()
    handleExternalMessage(PROD_PAGE_URL, connectFrame('connect-1'), ledger, NOW, IDENTITY)
    expect(
      handleExternalMessage(
        FOREIGN_PAGE_URL,
        connectFrame('connect-1'),
        ledger,
        NOW + 1,
        IDENTITY,
      ),
    ).toBeNull()
  })

  it('CHANNEL PINNING: hello on the authenticated channel is dropped, never answered', () => {
    expect(
      handleExternalMessage(
        PROD_PAGE_URL,
        helloFrame(),
        new NonceLedger(),
        NOW,
        IDENTITY,
      ),
    ).toBeNull()
  })

  it('CHANNEL PINNING: reflected hello-ack, heartbeat, state, and error frames are dropped', () => {
    const ledger = new NonceLedger()
    expect(
      handleExternalMessage(PROD_PAGE_URL, buildHelloAck('p1', IDENTITY), ledger, NOW, IDENTITY),
    ).toBeNull()
    expect(
      handleExternalMessage(PROD_PAGE_URL, buildHeartbeat('h1', NOW), ledger, NOW, IDENTITY),
    ).toBeNull()
    expect(
      handleExternalMessage(PROD_PAGE_URL, buildState('s1', IDENTITY), ledger, NOW, IDENTITY),
    ).toBeNull()
    expect(
      handleExternalMessage(PROD_PAGE_URL, buildError('e1', 'bad-envelope', 'x'), ledger, NOW, IDENTITY),
    ).toBeNull()
  })

  it('a malformed envelope is answered with bad-envelope, never with silence', () => {
    const ledger = new NonceLedger()
    const reply = handleExternalMessage(PROD_PAGE_URL, 42, ledger, NOW, IDENTITY)
    expect(reply?.type).toBe('error')
    expect(errorPayloadOf(reply!).code).toBe('bad-envelope')
    // The reply still needs a valid nonce even when the request had none.
    expect(isValidNonce(reply!.nonce)).toBe(true)
  })

  it('a malformed envelope with a usable nonce echoes that nonce', () => {
    const ledger = new NonceLedger()
    const raw = { v: 1, type: 'connect', nonce: 'almost-1', payload: 'nope' }
    const reply = handleExternalMessage(PROD_PAGE_URL, raw, ledger, NOW, IDENTITY)
    expect(reply?.type).toBe('error')
    expect(reply?.nonce).toBe('almost-1')
    expect(errorPayloadOf(reply!).code).toBe('bad-envelope')
  })

  it('a well-formed frame on another major is answered with unsupported-version', () => {
    const reply = handleExternalMessage(
      PROD_PAGE_URL,
      { ...connectFrame('connect-9'), v: 3 },
      new NonceLedger(),
      NOW,
      IDENTITY,
    )
    expect(reply?.type).toBe('error')
    expect(reply?.nonce).toBe('connect-9')
    expect(errorPayloadOf(reply!).code).toBe('unsupported-version')
  })

  it('a connect requesting another major is answered with unsupported-version', () => {
    const frame = connectFrame('connect-8')
    frame.payload = { requestedVersion: 2 }
    const reply = handleExternalMessage(
      PROD_PAGE_URL,
      frame,
      new NonceLedger(),
      NOW,
      IDENTITY,
    )
    expect(reply?.type).toBe('error')
    expect(errorPayloadOf(reply!).code).toBe('unsupported-version')
  })

  it('a refused or unparsable frame consumes nothing: a clean retry is honoured', () => {
    const ledger = new NonceLedger()
    handleExternalMessage(FOREIGN_PAGE_URL, connectFrame('connect-1'), ledger, NOW, IDENTITY)
    handleExternalMessage(PROD_PAGE_URL, 42, ledger, NOW, IDENTITY)
    const retry = handleExternalMessage(
      PROD_PAGE_URL,
      connectFrame('connect-1'),
      ledger,
      NOW + 1,
      IDENTITY,
    )
    expect(retry?.type).toBe('connect-ack')
  })

  it('handleAuthFrame matches the handler: connect is the only honoured type', () => {
    const ledger = new NonceLedger()
    const decision = handleAuthFrame(connectFrame('connect-2'), ledger, NOW, IDENTITY)
    expect(decision.kind).toBe('reply')
    if (decision.kind === 'reply') {
      expect(decision.envelope.type).toBe('connect-ack')
    }
    expect(
      handleAuthFrame(helloFrame(), ledger, NOW, IDENTITY).kind,
    ).toBe('drop')
  })
})
