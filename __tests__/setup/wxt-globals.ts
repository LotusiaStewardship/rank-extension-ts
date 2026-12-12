/**
 * Minimal stand-ins for WXT's auto-imported globals.
 *
 * The background stores (entrypoints/background/stores/*) call `storage`
 * at module load (each store constructor defines its storage items) and
 * reach `browser.storage` inside their methods. The characterized code
 * paths (WalletBuilder, WalletManager craft paths, consolidation) never
 * depend on real persistence, so these stubs return inert storage items
 * and record nothing. A test that needs real storage behavior must not
 * rely on this file; it should mock `wxt/storage` explicitly.
 */

type StubItem = {
  key: string
  getValue: () => Promise<undefined>
  setValue: (value: unknown) => Promise<void>
}

const stubItem = (key: string): StubItem => ({
  key,
  getValue: async () => undefined,
  setValue: async () => undefined,
})

const storage = {
  defineItem: (key: string): StubItem => stubItem(key),
  getItem: async () => undefined,
  setItem: async () => undefined,
  getItems: async (items: Array<{ key: string }>) =>
    items.map(item => ({ key: item.key, value: undefined })),
  setItems: async () => undefined,
}

const browser = {
  storage: {
    local: {
      getKeys: async () => [] as string[],
    },
  },
}

;(globalThis as unknown as Record<string, unknown>).storage = storage
;(globalThis as unknown as Record<string, unknown>).browser = browser

export {}
