/**
 * Unit: the wallet backup confirmation flag (DEV-632).
 *
 * `local:wallet:backupConfirmed` is a new storage item outside the wallet
 * state object: the popup reads it for the backup reminder and the
 * onboarding flow writes it, so the wholesale wallet saves and loads must
 * never carry it. The suite stubs `wxt`'s auto-imported `storage` global
 * with an in-memory implementation before the store module loads (the
 * store singleton defines its items at import time).
 */

import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import type { WalletBalance } from '@/entrypoints/background/stores/wallet'

type WalletStoreModule = typeof import('@/entrypoints/background/stores/wallet')

/** In-memory stand-in for the WXT storage global, with `init` fallbacks */
const values = new Map<string, unknown>()
const memoryStorage = {
  defineItem: (key: string, options?: { init?: () => unknown }) => ({
    key,
    getValue: async () =>
      values.has(key) ? values.get(key) : options?.init?.(),
    setValue: async (value: unknown) => {
      values.set(key, value)
    },
  }),
  getItem: async (key: string) => ({ key, value: values.get(key) }),
  setItem: async (key: string, value: unknown) => {
    values.set(key, value)
  },
  getItems: async (keys: Array<{ key: string }>) =>
    keys.map(({ key }) => ({ key, value: values.get(key) })),
  setItems: async (
    entries: Array<{ item: { key: string }; value: unknown }>,
  ) => {
    entries.forEach(({ item, value }) => values.set(item.key, value))
  },
}

vi.stubGlobal('storage', memoryStorage)

let walletStore: WalletStoreModule['walletStore']
let DefaultWalletState: WalletStoreModule['DefaultWalletState']

beforeAll(async () => {
  const module: WalletStoreModule = await import(
    '@/entrypoints/background/stores/wallet'
  )
  walletStore = module.walletStore
  DefaultWalletState = module.DefaultWalletState
})

beforeEach(() => {
  values.clear()
})

describe('backupConfirmedStorageItem', () => {
  it('uses the local:wallet:backupConfirmed key', () => {
    expect(walletStore.backupConfirmedStorageItem.key).toBe(
      'local:wallet:backupConfirmed',
    )
  })

  it('reads false before the user confirmed a backup', async () => {
    expect(await walletStore.getBackupConfirmed()).toBe(false)
  })

  it('reads true once the flag is written', async () => {
    await walletStore.backupConfirmedStorageItem.setValue(true)
    expect(await walletStore.getBackupConfirmed()).toBe(true)
  })
})

describe('setBackupConfirmed (DEV-634)', () => {
  it('writes the confirmation the onboarding flow sets', async () => {
    await walletStore.setBackupConfirmed(true)
    expect(await walletStore.getBackupConfirmed()).toBe(true)
    expect(values.get('local:wallet:backupConfirmed')).toBe(true)
  })

  it('clears the flag through the same setter', async () => {
    await walletStore.setBackupConfirmed(true)
    await walletStore.setBackupConfirmed(false)
    expect(await walletStore.getBackupConfirmed()).toBe(false)
  })
})

describe('the flag stays outside the wallet state saves', () => {
  it('a wholesale wallet save does not write the backup flag', async () => {
    await walletStore.backupConfirmedStorageItem.setValue(true)
    const balance: WalletBalance = {
      total: '12480000000',
      spendable: '12480000000',
    }
    await walletStore.saveWalletState({ ...DefaultWalletState, balance })
    // the save round wrote its own state and left the flag alone
    expect(values.get('local:wallet:balance')).toEqual(balance)
    expect(await walletStore.getBackupConfirmed()).toBe(true)
  })

  it('a wholesale wallet load returns no backup flag field', async () => {
    const state = await walletStore.loadWalletState()
    expect(state).toBeDefined()
    expect(Object.keys(state as object)).not.toContain('backupConfirmed')
  })
})
