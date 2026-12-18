/**
 * The dashboard protocol driver (ADR-0011): the background half of the
 * dashboard-extension handshake.
 *
 * Registers the two authenticated-channel listeners:
 *
 * - `onMessageExternal`: one-shot request/response. A `connect` envelope
 *   from the dashboard origin is answered with the connect-ack
 *   capability proof; this is the handshake step that promotes the
 *   dashboard's link to `connected`.
 * - `onConnectExternal`: long-lived session ports. An established port
 *   receives a heartbeat envelope every HEARTBEAT_INTERVAL_MS and any
 *   state broadcast; a missed heartbeat is how the page demotes the
 *   link, so the port session is what keeps a connected link alive.
 *
 * Every inbound frame passes through the pure handler in
 * utils/extension-protocol.ts: the sender URL is validated against the
 * dashboard origin before anything is parsed, a foreign origin gets no
 * reply at all, and replays are refused through the shared nonce ledger.
 * The protocol carries version numbers and capability flags only; keys,
 * wallet state, and custody never reach this surface.
 *
 * The discovery channel (postMessage hello / hello-ack, presence only)
 * is answered by the dashboard-origin content script, never here: this
 * module emits nothing over postMessage.
 *
 * broadcastState() is the seam for post-connect updates. Nothing changes
 * the advertised identity at v1, so it has no caller yet; a wave that
 * moves the advertised surface calls it and the page learns through a
 * state frame.
 */

import {
  ADVERTISED_CAPABILITIES,
  HEARTBEAT_INTERVAL_MS,
  NonceLedger,
  buildHeartbeat,
  buildState,
  handleExternalMessage,
  isDashboardSenderUrl,
  type ProtocolEnvelope,
  type ProtocolIdentity,
} from '@/utils/extension-protocol'

/** The slice of a runtime Port this driver uses. */
interface ProtocolPort {
  postMessage(message: unknown): void
  onMessage: { addListener(callback: (message: unknown) => void): void }
  onDisconnect: { addListener(callback: () => void): void }
  disconnect(): void
  /** The page that opened the port; its URL is the origin check's input. */
  sender?: { url?: string } | undefined
}

/** One live dashboard page session on the authenticated channel. */
interface DashboardSession {
  port: ProtocolPort
  /** True once a connect-ack has gone out on this port. */
  established: boolean
  heartbeatTimer: ReturnType<typeof setInterval> | null
}

const sessions = new Set<DashboardSession>()
let ledger: NonceLedger | null = null
let identity: ProtocolIdentity | null = null
let started = false

/**
 * Register the dashboard protocol listeners. Idempotent: the background
 * script calls this once at startup and restarts re-run main(), so a
 * second call is a no-op.
 */
export function registerDashboardProtocol(): void {
  if (started) return
  started = true
  ledger = new NonceLedger()
  const manifest = browser.runtime.getManifest()
  identity = {
    extensionVersion: manifest.version_name ?? manifest.version,
    capabilities: ADVERTISED_CAPABILITIES,
  }
  // Browsers without externally_connectable runtime messaging simply
  // lack the listeners; the handshake is then unavailable, and postMessage
  // discovery still answers presence through the content script.
  browser.runtime.onMessageExternal?.addListener(
    (
      message: unknown,
      sender: { url?: string },
      sendResponse: (response: ProtocolEnvelope) => void,
    ) => {
      // The reply goes through sendResponse synchronously: it is the one
      // delivery path every messaging wrapper honors. A drop answers with
      // nothing at all.
      const reply = replyToExternalMessage(sender?.url, message)
      if (reply) sendResponse(reply)
    },
  )
  browser.runtime.onConnectExternal?.addListener((port: ProtocolPort) => {
    onExternalConnect(port)
  })
}

/**
 * One-shot authenticated-channel message from the dashboard page. The
 * reply is the envelope, or undefined for a silent drop (foreign origin,
 * unparsable frame, or a type that is not honoured here); the messaging
 * layer turns undefined into no response.
 */
function replyToExternalMessage(
  senderUrl: string | null | undefined,
  message: unknown,
): ProtocolEnvelope | undefined {
  if (!ledger || !identity) return undefined
  return (
    handleExternalMessage(senderUrl, message, ledger, Date.now(), identity) ??
    undefined
  )
}

/** A dashboard page opened a session port on the authenticated channel. */
function onExternalConnect(port: ProtocolPort): void {
  if (!ledger || !identity) return
  const senderUrl = port.sender?.url
  if (!isDashboardSenderUrl(senderUrl)) {
    port.disconnect()
    return
  }
  const session: DashboardSession = {
    port,
    established: false,
    heartbeatTimer: null,
  }
  sessions.add(session)
  port.onMessage.addListener(raw => {
    const reply = replyToExternalMessage(senderUrl, raw)
    if (!reply) return
    port.postMessage(reply)
    if (reply.type === 'connect-ack') establishSession(session)
  })
  port.onDisconnect.addListener(() => {
    teardownSession(session)
  })
}

/**
 * A port earned its connect-ack: start the heartbeat cadence so the page
 * can tell a live link from a dead one (three missed intervals demote).
 */
function establishSession(session: DashboardSession): void {
  if (!ledger || session.established) return
  session.established = true
  session.heartbeatTimer = setInterval(() => {
    session.port.postMessage(buildHeartbeat(ledger!.issue(), Date.now()))
  }, HEARTBEAT_INTERVAL_MS)
}

/** A port went away (page closed, navigated, or the browser dropped it). */
function teardownSession(session: DashboardSession): void {
  if (session.heartbeatTimer !== null) clearInterval(session.heartbeatTimer)
  session.heartbeatTimer = null
  sessions.delete(session)
}

/**
 * Push a state envelope to every established session: the post-connect
 * update channel for a future change to the advertised surface. No
 * caller at v1; see the module doc.
 */
export function broadcastState(): void {
  if (!ledger || !identity) return
  const frame = buildState(ledger.issue(), identity)
  for (const session of sessions) {
    if (session.established) session.port.postMessage(frame)
  }
}
