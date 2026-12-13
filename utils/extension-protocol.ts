/**
 * The extension side of the dashboard-extension protocol (ADR-0011,
 * DEV-533), implemented against the contract in
 * rank-dashboard/docs/specs/extension-protocol.md (adopted by ADR-0002).
 *
 * Pure logic only: the versioned envelope, channel pinning, two-way
 * origin validation, the nonce ledger, heartbeat constants, envelope
 * builders, and the two pure frame handlers (discovery and
 * authenticated). No browser runtime appears in this file; the
 * entrypoints own the wiring (the dashboard-origin content script
 * answers postMessage discovery, the background module owns the
 * chrome.runtime channel), so the module stays importable by unit tests
 * with no extension runtime in sight.
 *
 * Trust model (ADR-0011's core): window.postMessage proves presence
 * only. The discovery handler can emit nothing but a hello-ack, so no
 * postMessage frame, however well-formed, can mint a connect-ack: a
 * connect-ack arriving over postMessage is a forgery tell and is
 * dropped. `connected` is earned only on the authenticated channel,
 * where the sender URL must match the dashboard origin before any frame
 * is parsed, and a foreign origin gets no reply at all.
 *
 * The protocol carries version numbers and capability flags only. Keys,
 * wallet state, and custody never reach this module (the protocol
 * context's invariant 1).
 */

// ---------------------------------------------------------------------------
// Envelope
// ---------------------------------------------------------------------------

/** The protocol major version. Both sides must speak this exactly. */
export const PROTOCOL_VERSION = 1

export type ProtocolMessageType =
  | 'hello'
  | 'hello-ack'
  | 'connect'
  | 'connect-ack'
  | 'heartbeat'
  | 'state'
  | 'error'

const MESSAGE_TYPES: ReadonlySet<string> = new Set<ProtocolMessageType>([
  'hello',
  'hello-ack',
  'connect',
  'connect-ack',
  'heartbeat',
  'state',
  'error',
])

const NONCE_PATTERN = /^[A-Za-z0-9-]{1,128}$/

/** True when the value is a nonce the envelope rules accept. */
export function isValidNonce(value: unknown): value is string {
  return typeof value === 'string' && NONCE_PATTERN.test(value)
}

/** The versioned protocol frame every message rides in. */
export interface ProtocolEnvelope {
  v: number
  type: ProtocolMessageType
  nonce: string
  payload: Record<string, unknown>
}

/** True only when the frame satisfies every envelope rule (v is checked too). */
export function isEnvelope(value: unknown): value is ProtocolEnvelope {
  return parseFrame(value).ok
}

/** Why a frame failed to parse. */
export type ParseFailure = 'bad-envelope' | 'unsupported-version'

export type ParseFrameResult =
  | { ok: true; frame: ProtocolEnvelope }
  | { ok: false; code: ParseFailure }

/**
 * Parse one untrusted frame, keeping the spec's two failure codes apart:
 * a well-formed frame on another major is an `unsupported-version` case
 * (answered with an error), while anything shape-broken is a
 * `bad-envelope` case (answered on the authenticated channel, dropped
 * silently on discovery). The version rule is checked first: a frame
 * claiming another major is a version problem even if the rest is sound.
 */
export function parseFrame(value: unknown): ParseFrameResult {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ok: false, code: 'bad-envelope' }
  }
  const frame = value as Record<string, unknown>
  if (typeof frame.v !== 'number' || !Number.isInteger(frame.v)) {
    return { ok: false, code: 'bad-envelope' }
  }
  if (frame.v !== PROTOCOL_VERSION) {
    return { ok: false, code: 'unsupported-version' }
  }
  if (typeof frame.type !== 'string' || !MESSAGE_TYPES.has(frame.type)) {
    return { ok: false, code: 'bad-envelope' }
  }
  if (!isValidNonce(frame.nonce)) {
    return { ok: false, code: 'bad-envelope' }
  }
  if (
    typeof frame.payload !== 'object' ||
    frame.payload === null ||
    Array.isArray(frame.payload)
  ) {
    return { ok: false, code: 'bad-envelope' }
  }
  return { ok: true, frame: value as ProtocolEnvelope }
}

// ---------------------------------------------------------------------------
// Channel pinning
// ---------------------------------------------------------------------------

/** Which authority a message type carries (the spec's channel pinning). */
export type ProtocolChannel = 'discovery' | 'authenticated'

const DISCOVERY_TYPES: ReadonlySet<ProtocolMessageType> = new Set([
  'hello',
  'hello-ack',
])

/**
 * The channel a type is legal on. Discovery types prove presence;
 * everything else is authenticated-channel only. A listener that
 * receives an authenticated-typed frame over postMessage holds a forgery
 * tell and must drop it: the mapping below is how ADR-0011's "no
 * postMessage path to connected" is enforced structurally, not by
 * discipline.
 */
export function envelopeChannel(type: ProtocolMessageType): ProtocolChannel {
  return DISCOVERY_TYPES.has(type) ? 'discovery' : 'authenticated'
}

// ---------------------------------------------------------------------------
// Two-way origin validation (the extension's half)
// ---------------------------------------------------------------------------

/**
 * The dashboard origin in production (the ruled origin for the
 * protocol's two-way check).
 */
export const DASHBOARD_ORIGIN = 'https://web.lotusia.org'

/**
 * DEV-ONLY: the local dashboard dev server origin, still trusted by this
 * pure gate so the dashboard dev flow can keep referencing it. The
 * release manifest does NOT carry it: localhost is absent from
 * externally_connectable and from the dashboard content script matches,
 * so no delivery path in a release build reaches the gate from
 * localhost. A dev handshake against localhost needs a temporary local
 * revert of those manifest entries.
 */
export const DASHBOARD_DEV_ORIGIN = 'http://localhost:3000'

export const DASHBOARD_ORIGINS: readonly string[] = [
  DASHBOARD_ORIGIN,
  DASHBOARD_DEV_ORIGIN,
]

/** True when the origin is one of the dashboard origins, exactly. */
export function isDashboardOrigin(origin: string | null | undefined): boolean {
  return origin != null && DASHBOARD_ORIGINS.includes(origin)
}

/**
 * The extension's half of the two-way origin check: a runtime sender is
 * trusted only when its URL's origin equals a dashboard origin, exactly.
 * A missing, empty, or unparseable URL never matches (never confirm
 * anything to a foreign origin).
 */
export function isDashboardSenderUrl(
  url: string | null | undefined,
): boolean {
  if (!url) return false
  try {
    return isDashboardOrigin(new URL(url).origin)
  } catch {
    return false
  }
}

// ---------------------------------------------------------------------------
// Capabilities
// ---------------------------------------------------------------------------

/** This extension casts votes on the user's explicit action. */
export const CAPABILITY_VOTE = 'vote'

/**
 * Reserved at v1: revealed-state payloads for voted content. Never
 * advertised until the capability ships; unknown flags are treated as
 * absent by the counterparty, never as errors.
 */
export const CAPABILITY_REVEAL = 'reveal'

/**
 * The capability flags this extension advertises at v1. Display and
 * permission data only: the list must never grow to carry key material,
 * wallet state, or any credential-like payload (ADR-0011's boundary).
 */
export const ADVERTISED_CAPABILITIES: readonly string[] = [CAPABILITY_VOTE]

// ---------------------------------------------------------------------------
// Nonce ledger
// ---------------------------------------------------------------------------

/** A seen nonce is refused for this long; the record is pruned after. */
export const NONCE_TTL_MS = 30_000

let nonceFallbackCounter = 0

function defaultNonceId(): string {
  const c = globalThis.crypto
  if (c && typeof c.randomUUID === 'function') return c.randomUUID()
  // Last resort (old browsers): time + counter + random. The ledger's
  // guarantees come from one-time consumption, not from the id's strength.
  nonceFallbackCounter += 1
  return `${Date.now()}-${nonceFallbackCounter}-${Math.random().toString(36).slice(2, 10)}`
}

/**
 * The extension's nonce ledger. Its role inverts the page's: the page
 * issues request nonces and correlates replies, while the extension
 * echoes them unchanged and refuses a nonce it has already consumed
 * (one-time consumption, the replay defence). Outgoing frames (heartbeat
 * and state) are unsolicited, so their fresh nonces need no correlation
 * record and `issue` stores nothing.
 *
 * The ledger's memory is bounded by the TTL: a seen record is pruned
 * once it ages out, so a nonce replayed after the window can be consumed
 * again. The replay window is therefore the TTL, and the page's own
 * outstanding-request ledger stays the primary replay defence; the
 * extension's ledger is the second gate on the authenticated channel.
 */
export class NonceLedger {
  private readonly seen = new Map<string, number>()

  constructor(
    private readonly newId: () => string = defaultNonceId,
    private readonly ttlMs: number = NONCE_TTL_MS,
  ) {}

  /** A fresh nonce for an outgoing frame. Not recorded: nothing correlates it. */
  issue(): string {
    return this.newId()
  }

  /**
   * Consume a request nonce: true only on first sight. A second consume
   * of the same nonce inside the TTL is a replay and fails; records older
   * than the TTL are pruned on the way in.
   */
  consume(nonce: string, now: number): boolean {
    for (const [seenNonce, seenAt] of this.seen) {
      if (now - seenAt > this.ttlMs) this.seen.delete(seenNonce)
    }
    if (this.seen.has(nonce)) return false
    this.seen.set(nonce, now)
    return true
  }
}

// ---------------------------------------------------------------------------
// Heartbeat
// ---------------------------------------------------------------------------

/** The extension's heartbeat cadence on the authenticated channel. */
export const HEARTBEAT_INTERVAL_MS = 15_000

/**
 * Miss this much heartbeat and the dashboard demotes the link to
 * not-installed (three intervals). Enforced by the page; pinned here so
 * both sides quote the same number.
 */
export const HEARTBEAT_TIMEOUT_MS = 45_000

// ---------------------------------------------------------------------------
// Envelope builders
// ---------------------------------------------------------------------------

/** The protocol identity this extension presents: version and flags only. */
export interface ProtocolIdentity {
  extensionVersion: string
  capabilities: readonly string[]
}

function envelope(
  type: ProtocolMessageType,
  nonce: string,
  payload: Record<string, unknown>,
): ProtocolEnvelope {
  return { v: PROTOCOL_VERSION, type, nonce, payload }
}

/** Presence proof for a discovery probe: hello-ack for the page's hello. */
export function buildHelloAck(
  nonce: string,
  identity: ProtocolIdentity,
): ProtocolEnvelope {
  return envelope('hello-ack', nonce, {
    protocolVersion: PROTOCOL_VERSION,
    extensionVersion: identity.extensionVersion,
  })
}

/** The capability proof: the only frame that may promote the page to connected. */
export function buildConnectAck(
  nonce: string,
  identity: ProtocolIdentity,
): ProtocolEnvelope {
  return envelope('connect-ack', nonce, {
    protocolVersion: PROTOCOL_VERSION,
    extensionVersion: identity.extensionVersion,
    capabilities: [...identity.capabilities],
  })
}

/** The keepalive push: sentAt is the sender clock, informational only. */
export function buildHeartbeat(nonce: string, sentAt: number): ProtocolEnvelope {
  return envelope('heartbeat', nonce, { sentAt })
}

/** A post-connect update (version and flags only). */
export function buildState(
  nonce: string,
  identity: ProtocolIdentity,
): ProtocolEnvelope {
  return envelope('state', nonce, {
    extensionVersion: identity.extensionVersion,
    capabilities: [...identity.capabilities],
  })
}

/** An error frame, answered on the channel of the message it replies to. */
export function buildError(
  nonce: string,
  code: ProtocolErrorCode,
  message: string,
): ProtocolEnvelope {
  return envelope('error', nonce, { code, message })
}

// ---------------------------------------------------------------------------
// The error codes the spec names
// ---------------------------------------------------------------------------

export type ProtocolErrorCode =
  | 'bad-envelope'
  | 'bad-nonce'
  | 'unsupported-version'
  | 'wrong-channel'
  | 'wrong-origin'

// ---------------------------------------------------------------------------
// Discovery channel handler (postMessage, presence only)
// ---------------------------------------------------------------------------

function errorForFailure(
  code: ParseFailure,
  raw: unknown,
  newNonce: () => string,
): ProtocolEnvelope | null {
  // Malformed envelopes are dropped silently everywhere. A well-formed
  // frame on another major is answered with unsupported-version on the
  // channel it arrived on, echoing the nonce when it is usable.
  if (code !== 'unsupported-version') return null
  const nonce =
    typeof raw === 'object' && raw !== null && isValidNonce((raw as Record<string, unknown>).nonce)
      ? (raw as Record<string, unknown>).nonce as string
      : newNonce()
  return buildError(
    nonce,
    'unsupported-version',
    'the frame speaks a protocol major this extension does not support',
  )
}

/**
 * Handle one untrusted postMessage event on the dashboard page. The
 * content script checks `event.source === window` before calling; this
 * function owns the rest: origin validation first (a foreign or empty
 * origin gets no reply, ever), then parsing, then the structural rule
 * that only a `hello` is honoured. Every other type, including a forged
 * connect-ack, is dropped: the discovery channel proves presence, never
 * connected.
 */
export function handleDiscoveryEvent(
  eventOrigin: string,
  raw: unknown,
  identity: ProtocolIdentity,
  newNonce: () => string = defaultNonceId,
): ProtocolEnvelope | null {
  if (!isDashboardOrigin(eventOrigin)) return null
  const parsed = parseFrame(raw)
  if (!parsed.ok) return errorForFailure(parsed.code, raw, newNonce)
  const frame = parsed.frame
  // Channel pinning: hello is the only page-to-extension frame the
  // discovery channel may carry. An authenticated-typed frame here is a
  // forgery tell and is dropped without a reply.
  if (frame.type !== 'hello') return null
  const requested = frame.payload['requestedVersion']
  if (typeof requested === 'number' && requested !== PROTOCOL_VERSION) {
    return buildError(
      frame.nonce,
      'unsupported-version',
      'the requested protocol major is not supported',
    )
  }
  return buildHelloAck(frame.nonce, identity)
}

// ---------------------------------------------------------------------------
// Authenticated channel handler (chrome.runtime, the connect proof)
// ---------------------------------------------------------------------------

/** The pure answer to one authenticated-channel frame. */
export type AuthDecision =
  | { kind: 'reply'; envelope: ProtocolEnvelope }
  | { kind: 'drop' }

/**
 * Decide the reply to one origin-validated, well-formed frame on the
 * authenticated channel. `connect` is the only page-to-extension frame
 * this channel carries at v1: its nonce is consumed once (a replay is
 * answered with bad-nonce) and the reply is the connect-ack capability
 * proof. Anything else, including a reflected hello-ack, is dropped.
 */
export function handleAuthFrame(
  frame: ProtocolEnvelope,
  ledger: NonceLedger,
  now: number,
  identity: ProtocolIdentity,
): AuthDecision {
  if (frame.type !== 'connect') return { kind: 'drop' }
  const requested = frame.payload['requestedVersion']
  if (typeof requested === 'number' && requested !== PROTOCOL_VERSION) {
    return {
      kind: 'reply',
      envelope: buildError(
        frame.nonce,
        'unsupported-version',
        'the requested protocol major is not supported',
      ),
    }
  }
  if (!ledger.consume(frame.nonce, now)) {
    return {
      kind: 'reply',
      envelope: buildError(
        frame.nonce,
        'bad-nonce',
        'the nonce is unknown or was already consumed',
      ),
    }
  }
  return { kind: 'reply', envelope: buildConnectAck(frame.nonce, identity) }
}

/**
 * The full authenticated-channel entry: sender validation, parsing, and
 * the frame decision, in the order the background listener applies them.
 * This is the function the background wiring delegates to, kept pure so
 * the refusal matrix is testable without a browser. Returns null for a
 * silent drop (a foreign origin, an unparsable reply, or a non-connect
 * frame); the caller sends nothing when it sees null.
 */
export function handleExternalMessage(
  senderUrl: string | null | undefined,
  raw: unknown,
  ledger: NonceLedger,
  now: number,
  identity: ProtocolIdentity,
): ProtocolEnvelope | null {
  // Two-way origin validation, extension side: never confirm anything to
  // a foreign origin, so the origin gate precedes every reply.
  if (!isDashboardSenderUrl(senderUrl)) return null
  const parsed = parseFrame(raw)
  if (!parsed.ok) {
    // Malformed envelopes are answered with an error on the
    // authenticated channel (the spec's error handling table).
    const frameNonce =
      typeof raw === 'object' && raw !== null && isValidNonce((raw as Record<string, unknown>).nonce)
        ? (raw as Record<string, unknown>).nonce as string
        : ledger.issue()
    const code: ProtocolErrorCode =
      parsed.code === 'unsupported-version' ? 'unsupported-version' : 'bad-envelope'
    return buildError(
      frameNonce,
      code,
      code === 'unsupported-version'
        ? 'the frame speaks a protocol major this extension does not support'
        : 'the frame is not a protocol envelope',
    )
  }
  const decision = handleAuthFrame(parsed.frame, ledger, now, identity)
  return decision.kind === 'reply' ? decision.envelope : null
}
