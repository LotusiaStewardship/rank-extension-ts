/**
 * Discovery responder for the dashboard-extension protocol (ADR-0011).
 *
 * Content script on the dashboard origin (the production origin plus the
 * dev-only local origin in the matches below). It answers window
 * postMessage discovery probes and nothing else: a valid hello envelope
 * from the page's own origin gets a hello-ack back, presence only.
 *
 * The structural rule is absolute here (ADR-0011): postMessage proves
 * presence and can never produce connected, because any code running in
 * the page can forge a postMessage frame. The pure handler in
 * utils/extension-protocol.ts can emit nothing but a hello-ack, so a
 * forged connect-ack (or any authenticated-typed frame) posted into the
 * page is dropped without a reply. The connect proof lives on the
 * authenticated chrome.runtime channel in the background
 * (entrypoints/background/modules/dashboard.ts), reachable only through
 * the manifest's externally_connectable list.
 */

import {
  ADVERTISED_CAPABILITIES,
  DASHBOARD_DEV_ORIGIN,
  DASHBOARD_ORIGIN,
  handleDiscoveryEvent,
  type ProtocolIdentity,
} from '@/utils/extension-protocol'

/**
 * The extension's protocol identity for presence advertising: version and
 * capability flags only, never wallet state.
 */
function extensionIdentity(): ProtocolIdentity {
  return {
    extensionVersion: manifestVersion(),
    capabilities: ADVERTISED_CAPABILITIES,
  }
}

/** The manifest's full display version string, or empty when unavailable. */
function manifestVersion(): string {
  try {
    const manifest = browser.runtime.getManifest()
    return manifest.version_name ?? manifest.version
  } catch {
    return ''
  }
}

export default defineContentScript({
  matches: [`${DASHBOARD_ORIGIN}/*`, `${DASHBOARD_DEV_ORIGIN}/*`],
  // Discovery probes can arrive during the dashboard's first paint; the
  // responder is passive and cheap, so register as early as possible.
  runAt: 'document_start',
  main() {
    const identity = extensionIdentity()
    window.addEventListener('message', event => {
      // Only frames targeted at this window from the page itself: the
      // origin, source, and envelope checks all live in the pure handler
      // and the guard below.
      if (event.source !== window) return
      const reply = handleDiscoveryEvent(event.origin, event.data, identity)
      if (reply) event.source.postMessage(reply, event.origin)
    })
  },
})
