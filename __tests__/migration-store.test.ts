/**
 * Unit: the migration marker store and read-only summary (DEV-670).
 *
 * `local:migration:completed` is a new storage item outside the wallet
 * state object: the popup migration gate writes it on Continue, fresh
 * onboarding completion writes it, and the content script watches it.
 * Everything else the store reads is existing v1 state and stays
 * read-only. The store stubs `wxt`'s auto-imported `storage` global with
 * an in-memory implementation before the module loads (the singleton
 * defines its items at import time).
 */
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'

type MigrationStoreModule =
  typeof import('@/entrypoints/background/stores/migration')

/** In-memory stand-in for the WXT storage global, with `init` fallbacks */
const values = new Map<string, unknown>()
let failOnSet = false
const memoryStorage = {
  defineItem: (key: string, options?: { init?: () => unknown }) => ({
    key,
    getValue: async () =>
      values.has(key) ? values.get(key) : options?.init?.(),
    setValue: async (value: unknown) => {
      if (failOnSet) {
        throw new Error('storage write failed')
      }
      values.set(key, value)
    },
    watch: () => () => undefined,
  }),
  getItem: async (key: string) => (values.has(key) ? values.get(key) : null),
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

let migrationStore: MigrationStoreModule['migrationStore']
let MIGRATION_COMPLETED_KEY: MigrationStoreModule['MIGRATION_COMPLETED_KEY']

beforeAll(async () => {
  const module: MigrationStoreModule = await import(
    '@/entrypoints/background/stores/migration'
  )
  migrationStore = module.migrationStore
  MIGRATION_COMPLETED_KEY = module.MIGRATION_COMPLETED_KEY
})

beforeEach(() => {
  values.clear()
  failOnSet = false
})

describe('the migration marker key', () => {
  it('uses local:migration:completed', () => {
    expect(MIGRATION_COMPLETED_KEY).toBe('local:migration:completed')
    expect(migrationStore.completedStorageItem.key).toBe(
      'local:migration:completed',
    )
  })

  it('reads false before the marker is written', async () => {
    expect(await migrationStore.getCompleted()).toBe(false)
  })

  it('writes true on completion and reads it back', async () => {
    await migrationStore.setCompleted(true)
    expect(values.get('local:migration:completed')).toBe(true)
    expect(await migrationStore.getCompleted()).toBe(true)
  })

  it('propagates a failed marker write so the screen can show failed', async () => {
    failOnSet = true
    await expect(migrationStore.setCompleted(true)).rejects.toThrow(
      'storage write failed',
    )
    expect(values.has('local:migration:completed')).toBe(false)
  })
})

describe('needsMigration', () => {
  it('is true for a stored seed phrase with the marker absent', async () => {
    values.set('local:wallet:seedPhrase', 'one two three')
    expect(await migrationStore.needsMigration()).toBe(true)
  })

  it('is false once the marker is present', async () => {
    values.set('local:wallet:seedPhrase', 'one two three')
    values.set('local:migration:completed', true)
    expect(await migrationStore.needsMigration()).toBe(false)
  })

  it('is false with no seed phrase, marker or not', async () => {
    expect(await migrationStore.needsMigration()).toBe(false)
    values.set('local:wallet:seedPhrase', '')
    expect(await migrationStore.needsMigration()).toBe(false)
  })
})

describe('getSummary', () => {
  it('reads the address, balance, and registration flag without writing', async () => {
    values.set(
      'local:wallet:address',
      'lotus_16PSJQrF8xbn6NmvRVM9sD12HvsyuQjLQNkQN6UG1',
    )
    values.set('local:wallet:balance', {
      total: '12480000000',
      spendable: '12480000000',
    })
    values.set('local:instance:optin', true)
    expect(await migrationStore.getSummary()).toEqual({
      address: 'lotus_16PSJQrF8xbn6NmvRVM9sD12HvsyuQjLQNkQN6UG1',
      totalBalance: '12480000000',
      registered: true,
    })
    // read-only: nothing beyond the values the test seeded was written
    expect(values.get('local:migration:completed')).toBeUndefined()
    expect(values.get('local:wallet:backupConfirmed')).toBeUndefined()
  })

  it('answers the safe empty summary when no v1 values exist', async () => {
    expect(await migrationStore.getSummary()).toEqual({
      address: '',
      totalBalance: '0',
      registered: false,
    })
  })
})
