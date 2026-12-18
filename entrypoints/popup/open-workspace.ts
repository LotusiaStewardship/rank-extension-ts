/**
 * The Open workspace affordance (DEV-629)
 *
 * The Chrome side panel is the workspace surface. Firefox keeps the popup
 * only: it has no sidePanel API, so the affordance reports whether it can
 * exist and the popup hides it where it cannot work.
 */

/** The destination the workspace panel opens to */
export type WorkspaceRoute = 'default' | 'curation'

/** The side panel document WXT emits at the extension root */
export const WORKSPACE_PANEL_PATH = 'sidepanel.html'

/** The Curation route that focuses the custom vote amount input */
export const CURATION_FOCUS_HASH = '#curation?focus=vote-amount'

/**
 * True where the browser has a side panel to open (Chrome); false on Firefox.
 * @returns {boolean} Whether the Open workspace affordance belongs in the popup
 */
export const canOpenWorkspace = (): boolean =>
  import.meta.env.BROWSER !== 'firefox'

/**
 * Open the workspace side panel on the active tab, configuring the panel
 * path for that tab before opening so the deep link lands on Curation with
 * the vote amount control focused. The default route resets the tab's
 * panel path to the plain document so the primary action keeps opening the
 * default page. Called from the popup's own click, which is the user
 * gesture Chrome requires for `sidePanel.open`.
 * @param route - The workspace destination to open
 */
export async function openWorkspace(
  route: WorkspaceRoute = 'default',
): Promise<void> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true })
  if (!tab?.id) {
    console.error('no active tab to anchor the workspace panel to')
    return
  }
  const path =
    route === 'curation'
      ? `${WORKSPACE_PANEL_PATH}${CURATION_FOCUS_HASH}`
      : WORKSPACE_PANEL_PATH
  await browser.sidePanel.setOptions({ tabId: tab.id, path })
  await browser.sidePanel.open({ tabId: tab.id })
}
