/**
 * Unit: the panel's appearance mode store (DEV-631).
 *
 * The store owns the localStorage key the pre-paint script and the
 * Settings toggle share: reading degrades to system on anything unusable,
 * applying pins the class on the root (system clears both), and a failed
 * write keeps the in-page class.
 */

import { describe, it, expect } from 'vitest'
import {
  PANEL_MODE_STORAGE_KEY,
  readStoredMode,
  applyMode,
  applyStoredMode,
  storeMode,
} from '@/components/settings/panel-mode'

/** A fake document root whose classList records its membership */
function fakeRoot() {
  const classes = new Set<string>()
  return {
    classList: {
      contains: (name: string) => classes.has(name),
      add: (name: string) => classes.add(name),
      remove: (...names: string[]) => {
        for (const name of names) {
          classes.delete(name)
        }
      },
    },
    has: (name: string) => classes.has(name),
  }
}

describe('readStoredMode', () => {
  it('reads the shared storage key', () => {
    expect(PANEL_MODE_STORAGE_KEY).toBe('lotusia:panel:mode')
  })

  it('degrades to system when nothing is stored', () => {
    expect(readStoredMode(() => null)).toBe('system')
  })

  it('reads each stored setting', () => {
    expect(readStoredMode(() => 'dark')).toBe('dark')
    expect(readStoredMode(() => 'light')).toBe('light')
    expect(readStoredMode(() => 'system')).toBe('system')
  })

  it('degrades to system on a malformed value', () => {
    expect(readStoredMode(() => 'sepia')).toBe('system')
  })

  it('degrades to system when storage throws', () => {
    expect(readStoredMode(() => { throw new Error('blocked') })).toBe('system')
  })
})

describe('applyMode', () => {
  it('pins the dark and light classes', () => {
    const dark = fakeRoot()
    applyMode('dark', dark as unknown as HTMLElement)
    expect(dark.has('dark')).toBe(true)
    expect(dark.has('light')).toBe(false)
    const light = fakeRoot()
    applyMode('light', light as unknown as HTMLElement)
    expect(light.has('light')).toBe(true)
    expect(light.has('dark')).toBe(false)
  })

  it('clears both classes for system', () => {
    const root = fakeRoot()
    root.classList.add('dark')
    applyMode('system', root as unknown as HTMLElement)
    expect(root.has('dark')).toBe(false)
    expect(root.has('light')).toBe(false)
  })
})

describe('applyStoredMode', () => {
  it('applies the stored mode to the root', () => {
    const root = fakeRoot()
    applyStoredMode(() => 'dark', root as unknown as HTMLElement)
    expect(root.has('dark')).toBe(true)
  })

  it('leaves the root classless for system', () => {
    const root = fakeRoot()
    root.classList.add('light')
    applyStoredMode(() => 'system', root as unknown as HTMLElement)
    expect(root.has('light')).toBe(false)
  })
})

describe('storeMode', () => {
  it('persists the mode under the shared key', () => {
    const written: Record<string, string> = {}
    storeMode('dark', (key, value) => {
      written[key] = value
    })
    expect(written[PANEL_MODE_STORAGE_KEY]).toBe('dark')
  })

  it('swallows a failed write', () => {
    expect(() =>
      storeMode('light', () => {
        throw new Error('blocked')
      }),
    ).not.toThrow()
  })
})
