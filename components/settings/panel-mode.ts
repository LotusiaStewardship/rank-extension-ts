/**
 * The side panel's appearance mode store (DEV-631).
 *
 * The panel pins its color mode with the root-class contract the theme and
 * `LModeToggle` share: a `dark` or `light` class on `document.documentElement`,
 * and no class at all for system. The store owns the localStorage key that
 * both writers use, so the pre-paint script in
 * `entrypoints/sidepanel/index.html` and the Settings toggle cannot drift
 * apart: the pre-paint script mirrors `readStoredMode` plus `applyMode`
 * inline (a classic inline script cannot import a module), and this module
 * is the authority both follow.
 *
 * Storage can be unavailable (a blocked origin, private mode); every read
 * and write degrades to the system setting rather than throwing, the same
 * posture `LModeToggle` takes.
 */

/** The localStorage key for the panel's appearance setting. */
export const PANEL_MODE_STORAGE_KEY = 'lotusia:panel:mode'

/** The stored appearance setting: pinned mode, or system. */
export type PanelMode = 'system' | 'dark' | 'light'

/**
 * Read the stored mode, tolerating missing or malformed storage.
 * @param read - The getter, injected so tests run without a storage backend
 * @returns {PanelMode} The stored setting, or `'system'` when nothing usable is stored
 */
export function readStoredMode(
  read: (key: string) => string | null = key => window.localStorage.getItem(key),
): PanelMode {
  try {
    const stored = read(PANEL_MODE_STORAGE_KEY)
    return stored === 'dark' || stored === 'light' || stored === 'system'
      ? stored
      : 'system'
  } catch {
    return 'system'
  }
}

/**
 * Apply a mode to a document root: pin the class, or clear both for system.
 * @param mode - The mode to apply
 * @param root - The root element, injected so tests run without a DOM
 */
export function applyMode(
  mode: PanelMode,
  root: Pick<HTMLElement, 'classList'> = document.documentElement,
): void {
  root.classList.remove('dark', 'light')
  if (mode !== 'system') {
    root.classList.add(mode)
  }
}

/**
 * Read the stored mode and apply it to the document root; the pre-paint
 * composition, kept here so the inline mirror has one behavior to match.
 * @param read - The getter, injected so tests run without a storage backend
 * @param root - The root element, injected so tests run without a DOM
 */
export function applyStoredMode(
  read: (key: string) => string | null = key => window.localStorage.getItem(key),
  root: Pick<HTMLElement, 'classList'> = document.documentElement,
): void {
  applyMode(readStoredMode(read), root)
}

/**
 * Persist a mode. A failed write keeps the in-page class; only the next
 * panel open loses the choice.
 * @param mode - The mode to persist
 * @param write - The setter, injected so tests run without a storage backend
 */
export function storeMode(
  mode: PanelMode,
  write: (key: string, value: string) => void = (key, value) =>
    window.localStorage.setItem(key, value),
): void {
  try {
    write(PANEL_MODE_STORAGE_KEY, mode)
  } catch {
    // The class still applies for this panel session.
  }
}
