/**
 * The Open workspace affordance (DEV-629)
 *
 * The Chrome side panel is the workspace surface. Firefox keeps the popup
 * only: it has no sidePanel API, so the affordance reports whether it can
 * exist and the popup hides it where it cannot work.
 */

/**
 * True where the browser has a side panel to open (Chrome); false on Firefox.
 * @returns {boolean} Whether the Open workspace affordance belongs in the popup
 */
export const canOpenWorkspace = (): boolean =>
  import.meta.env.BROWSER !== 'firefox'

/**
 * Open the workspace side panel on the active tab. Called from the popup's
 * own click, which is the user gesture Chrome requires for `sidePanel.open`.
 */
export async function openWorkspace(): Promise<void> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true })
  if (!tab?.id) {
    console.error('no active tab to anchor the workspace panel to')
    return
  }
  await browser.sidePanel.open({ tabId: tab.id })
}
