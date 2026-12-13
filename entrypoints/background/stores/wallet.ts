import assert from 'assert'
// Storage value types
type WxtStorageValueString = string
type WxtStorageValueNumber = number
type WxtStorageValueBoolean = boolean
type WxtStorageValueObject = WalletBalance
// Storage item definition types
type WxtStorageItemString = ReturnType<
  typeof storage.defineItem<WxtStorageValueString>
>
type WxtStorageItemNumber = ReturnType<
  typeof storage.defineItem<WxtStorageValueNumber>
>
type WxtStorageItemBoolean = ReturnType<
  typeof storage.defineItem<WxtStorageValueBoolean>
>
type WxtStorageItemObject = ReturnType<
  typeof storage.defineItem<WxtStorageValueObject>
>
type WxtStorageItem =
  | WxtStorageItemString
  | WxtStorageItemNumber
  | WxtStorageItemBoolean
  | WxtStorageItemObject

/** Object containing the total, spendable, and immature balances of the wallet */
export type WalletBalance = {
  /** Sum of spendable and immature balance */
  total: string
  /** Spendable (i.e. mature) balance of the wallet in satoshis */
  spendable: string
}
export type WalletState = {
  seedPhrase: WxtStorageValueString
  xPrivkey: WxtStorageValueString
  signingKey: WxtStorageValueString
  address: WxtStorageValueString
  scriptPayload: WxtStorageValueString
  scriptHex: WxtStorageValueString
  utxos: WxtStorageValueString
  balance: WalletBalance
  tipHeight: WxtStorageValueNumber
  tipHash: WxtStorageValueString
  /** Timestamp of the tip block (DEV-669 chain state) */
  tipTimestamp: WxtStorageValueNumber
  /**
   * Median-time-past of the last 11 blocks, served by chronik per block
   * (DEV-669 chain state); the chain-anchor gate reads the stored value
   */
  medianTimestamp: WxtStorageValueNumber
}
export type ChainState = Pick<
  WalletState,
  'tipHeight' | 'tipHash' | 'tipTimestamp' | 'medianTimestamp'
>
export type MutableWalletState = Pick<WalletState, 'utxos' | 'balance'>
export type UIWalletState = Omit<
  WalletState,
  | 'seedPhrase'
  | 'xPrivkey'
  | 'signingKey'
  // The tip block's own timestamp and the node-served median-time-past
  // are chain-internal (DEV-669 gate input), never rendered by the UI
  | 'tipTimestamp'
  | 'medianTimestamp'
>

export const DefaultWalletState: WalletState = {
  seedPhrase: '',
  xPrivkey: '',
  signingKey: '',
  address: '',
  scriptPayload: '',
  scriptHex: '',
  utxos: '[]',
  balance: {
    total: '0',
    spendable: '0',
  },
  tipHeight: 0,
  tipHash: '',
  tipTimestamp: 0,
  medianTimestamp: 0,
}

class WalletStore {
  private wxtStorageItems: Record<keyof WalletState, WxtStorageItem>
  /**
   * Confirmation that the user backed up the recovery phrase (DEV-632).
   * Deliberately outside `wxtStorageItems`: it is not wallet state, so the
   * wholesale wallet saves and loads must never carry it. The popup reads
   * it for the backup reminder; the onboarding flow writes it.
   */
  private backupConfirmedItem: WxtStorageItemBoolean

  constructor() {
    this.backupConfirmedItem = storage.defineItem<WxtStorageValueBoolean>(
      'local:wallet:backupConfirmed',
      {
        init: () => false,
      },
    )
    this.wxtStorageItems = {
      seedPhrase: storage.defineItem<WxtStorageValueString>(
        'local:wallet:seedPhrase',
        {
          init: () => '',
        },
      ),
      xPrivkey: storage.defineItem<WxtStorageValueString>(
        'local:wallet:xPrivkey',
        {
          init: () => '',
        },
      ),
      signingKey: storage.defineItem<WxtStorageValueString>(
        'local:wallet:signingKey',
        {
          init: () => '',
        },
      ),
      address: storage.defineItem<WxtStorageValueString>(
        'local:wallet:address',
        {
          init: () => '',
        },
      ),
      scriptHex: storage.defineItem<WxtStorageValueString>(
        'local:wallet:scriptHex',
        {
          init: () => '',
        },
      ),
      scriptPayload: storage.defineItem<WxtStorageValueString>(
        'local:wallet:scriptPayload',
        {
          init: () => '',
        },
      ),
      utxos: storage.defineItem<WxtStorageValueString>('local:wallet:utxos', {
        init: () => '[]',
      }),
      balance: storage.defineItem<WxtStorageValueObject>(
        'local:wallet:balance',
        {
          init: () => ({
            total: '0',
            spendable: '0',
          }),
        },
      ),
      tipHeight: storage.defineItem<WxtStorageValueNumber>(
        'local:wallet:tipHeight',
        {
          init: () => 0,
        },
      ),
      tipHash: storage.defineItem<WxtStorageValueString>(
        'local:wallet:tipHash',
        {
          init: () => '',
        },
      ),
      // DEV-669 chain state: the tip block's own timestamp and chronik's
      // node-served median-time-past, persisted so the chain-anchor gate
      // reads storage through the manager instead of the network.
      tipTimestamp: storage.defineItem<WxtStorageValueNumber>(
        'local:wallet:tipTimestamp',
        {
          init: () => 0,
        },
      ),
      medianTimestamp: storage.defineItem<WxtStorageValueNumber>(
        'local:wallet:medianTimestamp',
        {
          init: () => 0,
        },
      ),
    }
  }
  async setScripthex(scriptHex: string) {
    await (this.wxtStorageItems.scriptHex as WxtStorageItemString).setValue(
      scriptHex,
    )
  }
  async setScriptPayload(scriptPayload: string) {
    await (this.wxtStorageItems.scriptPayload as WxtStorageItemString).setValue(
      scriptPayload,
    )
  }
  /** 20-byte P2PKH script payload */
  async getScriptPayload() {
    return await (
      this.wxtStorageItems.scriptPayload as WxtStorageItemString
    ).getValue()
  }
  /** Popup UI and content script tracks changes to script payload */
  get scriptPayloadStorageItem() {
    return this.wxtStorageItems.scriptPayload as WxtStorageItemString
  }
  /** Popup UI tracks changes to balance */
  get balanceStorageItem() {
    return this.wxtStorageItems.balance
  }
  /** Popup UI tracks changes to tip height */
  get tipHeightStorageItem() {
    return this.wxtStorageItems.tipHeight
  }
  /** Popup UI tracks changes to tip hash */
  get tipHashStorageItem() {
    return this.wxtStorageItems.tipHash
  }
  /**
   * The backup confirmation flag's storage item (DEV-632). The popup reads
   * and watches it for the backup reminder; the onboarding flow writes it.
   * @returns {WxtStorageItemBoolean}
   */
  get backupConfirmedStorageItem(): WxtStorageItemBoolean {
    return this.backupConfirmedItem
  }
  /**
   * Read the backup confirmation flag
   * @returns {Promise<boolean>} `true` once the user confirmed the backup
   */
  async getBackupConfirmed(): Promise<boolean> {
    return (await this.backupConfirmedItem.getValue()) ?? false
  }
  /**
   * Write the backup confirmation flag (DEV-634). The onboarding flow
   * sets it once the user confirmed the backup; the glance's backup
   * reminder reads the same flag and clears.
   * @param confirmed - The new confirmation state
   */
  async setBackupConfirmed(confirmed: boolean) {
    await this.backupConfirmedItem.setValue(confirmed)
  }
  /** Returns `true` if a wallet has already been initialized, `false` otherwise */
  hasSeedPhrase = async () => {
    return Boolean(await this.wxtStorageItems.seedPhrase.getValue())
  }
  /**
   *
   * @param state
   */
  saveMutableWalletState = async (state: MutableWalletState) => {
    console.log('saving mutable wallet state to localStorage')
    try {
      await storage.setItems(
        (Object.keys(state) as Array<keyof MutableWalletState>).map(key => ({
          item: this.wxtStorageItems[key],
          value: state[key],
        })),
      )
    } catch (e) {
      console.error(`saveMutableWalletState: ${e}`)
    }
  }
  /**
   * Save the blockchain state to localStorage
   * @param state The chain state to save
   */
  saveChainState = async (state: ChainState) => {
    console.log('saving chain state to localStorage')
    try {
      await storage.setItems(
        (Object.keys(state) as Array<keyof ChainState>).map(key => ({
          item: this.wxtStorageItems[key],
          value: state[key],
        })),
      )
    } catch (e) {
      console.error(`saveChainState: ${e}`)
    }
  }
  /**
   *
   * @param state
   */
  saveWalletState = async (state: WalletState) => {
    console.log('saving complete wallet state to localStorage')
    try {
      await storage.setItems(
        (Object.keys(state) as Array<keyof WalletState>).map(key => ({
          item: this.wxtStorageItems[key],
          value: state[key],
        })),
      )
    } catch (e) {
      console.error(`saveWalletState: ${e}`)
    }
  }
  /**
   *
   * @returns
   */
  loadWalletState = async () => {
    try {
      const walletStoreItems = await storage.getItems(
        (Object.keys(this.wxtStorageItems) as Array<keyof WalletState>).map(
          key => this.wxtStorageItems[key],
        ),
      )
      const walletState: Partial<WalletState> = {}
      while (walletStoreItems.length > 0) {
        // storage.getItems() guarantees order of data, so Array.shift() is safe
        const item = walletStoreItems.shift()
        assert(item, 'item is undefined.. corrupt walletStore?')
        const storeKey = item.key.split(':').pop() as keyof WalletState
        assert(storeKey, `walletStore key incorrectly formatted: ${storeKey}`)
        switch (storeKey) {
          case 'balance':
            walletState[storeKey] = item.value as WxtStorageValueObject
            break
          case 'tipHeight':
          case 'tipTimestamp':
          case 'medianTimestamp':
            walletState[storeKey] = item.value as WxtStorageValueNumber
            break
          // default to string storage values
          default:
            walletState[storeKey] = item.value as WxtStorageValueString
            break
        }
      }
      return walletState as WalletState
    } catch (e) {
      console.error(`loadWalletState: ${e}`)
    }
  }
}

const walletStore = new WalletStore()
export { walletStore }
