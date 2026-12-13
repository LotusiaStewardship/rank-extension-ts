/**
 * Unit: the popup's Open workspace path (DEV-629)
 *
 * canOpenWorkspace reports where the affordance belongs: Chrome has the
 * side panel to open, Firefox keeps the popup only, so the affordance
 * hides there. openWorkspace opens the panel on the active tab, backed by
 * the popup click's user gesture.
 */

import { describe, it, expect, afterEach, vi } from 'vitest'
import {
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
  it('opens the panel on the active tab', async () => {
    const open = vi.fn(async () => {})
    vi.stubGlobal('browser', {
      tabs: { query: vi.fn(async () => [{ id: 42 }]) },
      sidePanel: { open },
    })
    await openWorkspace()
    expect(open).toHaveBeenCalledWith({ tabId: 42 })
  })

  it('opens nothing when there is no active tab', async () => {
    const open = vi.fn(async () => {})
    vi.stubGlobal('browser', {
      tabs: { query: vi.fn(async () => []) },
      sidePanel: { open },
    })
    await openWorkspace()
    expect(open).not.toHaveBeenCalled()
  })
})
