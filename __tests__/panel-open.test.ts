/**
 * Unit: the popup's Open workspace path (DEV-629, DEV-769)
 *
 * canOpenWorkspace reports where the affordance belongs: Chrome has the
 * side panel to open, Firefox keeps the popup only, so the affordance
 * hides there. openWorkspace opens the panel on the active tab, backed by
 * the popup click's user gesture, and configures the panel path for the
 * tab before opening: the default route keeps the plain panel document,
 * and the Curation route carries the focus hash.
 */

import { describe, it, expect, afterEach, vi } from 'vitest'
import {
  CURATION_FOCUS_HASH,
  WORKSPACE_PANEL_PATH,
  canOpenWorkspace,
  openWorkspace,
} from '@/entrypoints/popup/open-workspace'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('canOpenWorkspace', () => {
  it('shows the affordance on Chrome', () => {
    vi.stubEnv('BROWSER', 'chrome')
    expect(canOpenWorkspace()).toBe(true)
  })

  it('hides the affordance on Firefox', () => {
    vi.stubEnv('BROWSER', 'firefox')
    expect(canOpenWorkspace()).toBe(false)
  })
})

describe('openWorkspace', () => {
  it('opens the default page on the active tab and resets the tab path', async () => {
    const setOptions = vi.fn(async () => {})
    const open = vi.fn(async () => {})
    vi.stubGlobal('browser', {
      tabs: { query: vi.fn(async () => [{ id: 42 }]) },
      sidePanel: { setOptions, open },
    })
    await openWorkspace()
    expect(setOptions).toHaveBeenCalledWith({
      tabId: 42,
      path: WORKSPACE_PANEL_PATH,
    })
    expect(open).toHaveBeenCalledWith({ tabId: 42 })
    expect(setOptions.mock.invocationCallOrder[0]).toBeLessThan(
      open.mock.invocationCallOrder[0]!,
    )
  })

  it('opens Curation with the vote amount control focused for the deep link', async () => {
    const setOptions = vi.fn(async () => {})
    const open = vi.fn(async () => {})
    vi.stubGlobal('browser', {
      tabs: { query: vi.fn(async () => [{ id: 42 }]) },
      sidePanel: { setOptions, open },
    })
    await openWorkspace('curation')
    expect(setOptions).toHaveBeenCalledWith({
      tabId: 42,
      path: `${WORKSPACE_PANEL_PATH}${CURATION_FOCUS_HASH}`,
    })
    expect(open).toHaveBeenCalledWith({ tabId: 42 })
    expect(setOptions.mock.invocationCallOrder[0]).toBeLessThan(
      open.mock.invocationCallOrder[0]!,
    )
    // The path points at the built panel document and carries the Curation
    // focus hash the panel's own routing parses
    expect(WORKSPACE_PANEL_PATH).toBe('sidepanel.html')
    expect(CURATION_FOCUS_HASH).toBe('#curation?focus=vote-amount')
  })

  it('opens nothing when there is no active tab', async () => {
    const setOptions = vi.fn(async () => {})
    const open = vi.fn(async () => {})
    vi.stubGlobal('browser', {
      tabs: { query: vi.fn(async () => []) },
      sidePanel: { setOptions, open },
    })
    await openWorkspace()
    expect(setOptions).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()
  })
})
