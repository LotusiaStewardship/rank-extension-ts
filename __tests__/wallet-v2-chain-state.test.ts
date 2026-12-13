/**
 * The wallet manager's chain state (DEV-669)
 *
 * The manager holds the RAM copy of the tip block state (tip height,
 * hash, timestamp, and chronik's node-served median-time-past), persists
 * it through the wallet store, and hands a getter on it to the
 * chain-anchor gate. Pins:
 *
 * - BlockConnected writes all four fields from the ONE REST block fetch
 *   it already made (the ws payload carries the block hash only).
 * - A block disconnected (reorg) resyncs against the REST tip.
 * - The websocket-reconnect resync refreshes the chain state before the
 *   UTXO cache rebuild.
 * - The gate reads the RAM copy with no chronik call on the send path,
 *   and deinit unwires the source.
 *
 * Reference: entrypoints/background/modules/wallet.ts
 * Reference: utils/chain-anchor.ts
 */

import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest'
import type { WalletManager } from '@/entrypoints/background/modules/wallet'
import {
  chainAnchorMtp,
  chainAnchorRuleActive,
  networkChainAnchor,
  setChainAnchorGateOverride,
  setChainAnchorTipStateSource,
} from '@/utils/chain-anchor'

type WalletModule = typeof import('@/entrypoints/background/modules/wallet')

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

// The store singleton defines its items at import time, so the storage
// global is stubbed before the manager module loads (see also
// wallet-backup-flag.test.ts).
vi.stubGlobal('storage', memoryStorage)

let WalletManagerClass: WalletModule['WalletManager']
type Manager = WalletManager

/** A chronik fake serving one fixed tip; counts the REST calls. */
function fakeChronik(tip: {
  hash: string
  height: number
  timestamp: string
  medianTimestamp: string
}) {
  const calls = { blockchainInfo: 0, block: 0 }
  return {
    calls,
    client: {
      blockchainInfo: async () => {
        calls.blockchainInfo++
        return { tipHash: tip.hash, tipHeight: tip.height }
      },
      block: async (hashOrHeight: string | number) => {
        calls.block++
        return {
          blockInfo: { height: tip.height, timestamp: tip.timestamp },
          blockDetails: { medianTimestamp: tip.medianTimestamp },
        }
      },
    },
  }
}

/** A fresh manager whose wallet carries zeroed chain state. */
function makeManager(): Manager {
  const wm = new WalletManagerClass() as Manager
  ;(wm as unknown as { wallet: unknown }).wallet = {
    seedPhrase: '',
    xPrivkey: null,
    signingKey: null,
    address: null,
    script: null,
    utxos: new Map(),
    balance: { total: '0', spendable: '0' },
    tipHeight: 0,
    tipHash: '',
    tipTimestamp: 0,
    medianTimestamp: 0,
  }
  return wm
}

/** Typed bracket access to a private arrow-field helper on a manager. */
function field<T>(wm: Manager, name: string): T {
  return (wm as unknown as Record<string, T>)[name]!
}

beforeAll(async () => {
  const module: WalletModule = await import(
    '@/entrypoints/background/modules/wallet'
  )
  WalletManagerClass = module.WalletManager
})

afterEach(() => {
  values.clear()
  setChainAnchorGateOverride(null)
  setChainAnchorTipStateSource(null)
})

const REST_TIP = {
  hash: 'tip-block-hash',
  height: 1_500_001,
  timestamp: '1797886000',
  medianTimestamp: '1797885990',
}

describe('handleWsBlockConnected writes the full tip block state', () => {
  it('updates all four chain-state fields from the one REST block fetch', async () => {
    const wm = makeManager()
    const chronik = fakeChronik(REST_TIP)
    ;(wm as unknown as { chronik: unknown }).chronik = chronik.client
    const handler = field<(data: unknown) => Promise<void>>(
      wm,
      'handleWsBlockConnected',
    )
    await handler('ws-block-hash')

    // The chain state carries the ws block hash plus the REST-fetched
    // height, timestamp, and node-served median-time-past
    expect(wm.chainState).toEqual({
      tipHeight: 1_500_001,
      tipHash: 'ws-block-hash',
      tipTimestamp: 1_797_886_000,
      medianTimestamp: 1_797_885_990,
    })
    // The ws payload is the hash only: exactly one REST fetch
    expect(chronik.calls.block).toBe(1)
    // Persisted through the wallet store
    expect(values.get('local:wallet:tipHeight')).toBe(1_500_001)
    expect(values.get('local:wallet:tipHash')).toBe('ws-block-hash')
    expect(values.get('local:wallet:tipTimestamp')).toBe(1_797_886_000)
    expect(values.get('local:wallet:medianTimestamp')).toBe(1_797_885_990)
  })
})

describe('handleWsBlockDisconnected resyncs against the REST tip', () => {
  it('refreshes the chain state with one blockchainInfo + one tip-block fetch', async () => {
    const wm = makeManager()
    const chronik = fakeChronik(REST_TIP)
    ;(wm as unknown as { chronik: unknown }).chronik = chronik.client
    const handler = field<(data: unknown) => Promise<void>>(
      wm,
      'handleWsBlockDisconnected',
    )
    await handler(undefined)

    expect(wm.chainState).toEqual({
      tipHeight: 1_500_001,
      tipHash: 'tip-block-hash',
      tipTimestamp: 1_797_886_000,
      medianTimestamp: 1_797_885_990,
    })
    expect(chronik.calls.blockchainInfo).toBe(1)
    expect(chronik.calls.block).toBe(1)
    expect(values.get('local:wallet:medianTimestamp')).toBe(1_797_885_990)
  })
})

describe('the websocket-reconnect resync', () => {
  it('refreshes the chain state before rebuilding the UTXO cache', async () => {
    const wm = makeManager()
    const chronik = fakeChronik(REST_TIP)
    ;(wm as unknown as { chronik: unknown }).chronik = chronik.client
    ;(wm as unknown as { scriptEndpoint: unknown }).scriptEndpoint = {
      utxos: async () => [],
    }
    const resync = field<(data: unknown) => Promise<void>>(
      wm,
      'resyncAfterReconnect',
    )
    await resync(undefined)

    expect(wm.chainState.tipHash).toBe('tip-block-hash')
    expect(wm.chainState.medianTimestamp).toBe(1_797_885_990)
    expect(chronik.calls.block).toBe(1)
    expect(wm.outpoints).toEqual([])
  })
})

describe('the chain-anchor gate reads the manager RAM copy', () => {
  it('resolves the gate from the stored value with no chronik call', async () => {
    const wm = makeManager()
    const chronik = fakeChronik(REST_TIP)
    ;(wm as unknown as { chronik: unknown }).chronik = chronik.client
    setChainAnchorTipStateSource(() => wm.chainState)

    const NOW = 1_797_885_990 + 24 * 60 * 60
    // Stored MTP below the activation instant: INACTIVE (fail-loud)
    const mutableWallet = wm as unknown as {
      wallet: { medianTimestamp: number }
    }
    mutableWallet.wallet.medianTimestamp = 1_797_885_990 - 1000
    expect(await chainAnchorRuleActive('mainnet', NOW)).toBe(false)
    expect(await networkChainAnchor('mainnet', NOW)).toBeNull()

    // The BlockConnected write lands (a higher MTP), the next gate call
    // flips ACTIVE with still zero chronik calls on the gate path
    mutableWallet.wallet.medianTimestamp = 1_797_886_500
    expect(await chainAnchorRuleActive('mainnet', NOW)).toBe(true)
    expect(await networkChainAnchor('mainnet', NOW)).not.toBeNull()
    expect(chronik.calls.blockchainInfo).toBe(0)
    expect(chronik.calls.block).toBe(0)
  })
})

describe('deinit unwires the gate source', () => {
  it('gate calls degrade to the offline fallback after deinit', async () => {
    const wm = makeManager()
    setChainAnchorTipStateSource(() => wm.chainState)
    expect(await chainAnchorMtp('mainnet')).toBe(0)
    await wm.deinit()
    await expect(chainAnchorMtp('mainnet')).rejects.toThrow()
  })
})
