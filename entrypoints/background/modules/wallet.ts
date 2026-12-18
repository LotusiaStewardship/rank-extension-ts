import assert from 'assert'
/** Types */
import type {
  ScriptChunkPlatformUTF8,
  ScriptChunkSentimentUTF8,
} from 'xpi-ts/lib/lokad'
import type { Buffer } from 'buffer/'
import type {
  OutPoint,
  ScriptEndpoint,
  ScriptUtxos,
  SubscribeMsg,
  WsEndpoint,
  Utxo as ChronikUtxo,
} from 'chronik-client'
import type {
  WalletState,
  ChainState,
  MutableWalletState,
  UIWalletState,
  WalletBalance,
} from '@/entrypoints/background/stores'
/** Modules */
import { ChronikClient } from 'chronik-client'
import {
  toPlatformBuf,
  toProfileIdBuf,
  toPostIdBuf,
  toSentimentOpCode,
} from 'xpi-ts/lib/lokad'
import {
  HDPrivateKey,
  Mnemonic,
  Script,
  PrivateKey,
  Transaction,
  Address,
  Message,
  Output,
  BufferUtil,
  PublicKeyHashInput,
} from 'xpi-ts/lib/bitcore'
import { walletStore } from '@/entrypoints/background/stores'
import { firstWalletReceiveIndex } from '@/utils/marker'
// Explicit imports of the utils-layer names this module uses. WXT also
// auto-imports them (the identifiers were previously unimported); naming
// them here keeps the module importable outside WXT's generated import
// map, which plain-node vitest has no access to (DEV-556).
import {
  RANK_OUTPUT_MIN_VALUE,
  WALLET_BIP44_COINTYPE,
  WALLET_BIP44_PURPOSE,
  WALLET_CHRONIK_URL,
  WALLET_MAX_TX_INPUTS,
  WALLET_MAX_TX_SIZE,
} from '@/utils/constants'
import {
  deserialize,
  serialize,
  toXPI,
} from '@/utils/functions'
// v2 manager subsystems (DEV-557): the ADR 004 signing funnel, the
// serialized event queue, the UTXO-cache helpers, and the websocket
// keep-alive supervisor.
import { signWithAdr004Gates } from '@/entrypoints/background/modules/wallet-signing'
import {
  drainEventQueue,
  emptyWalletEventQueue,
  type WalletEventQueue as EventQueue,
  type WalletEventProcessor as EventProcessor,
  type WalletEventData as EventData,
  type PendingWalletEvent as PendingEventProcessor,
} from '@/entrypoints/background/modules/wallet-queue'
import {
  isCoinbaseMature,
  outpointKey,
  parseOutpointKey,
} from '@/entrypoints/background/modules/wallet-utxo'
import {
  startWsPingSupervisor,
  type WsPingSupervisor,
} from '@/entrypoints/background/modules/wallet-lifecycle'
import {
  chainAnchorRuleActive,
  setChainAnchorTipStateSource,
} from '@/utils/chain-anchor'
const { saveChainState, saveMutableWalletState, loadWalletState } = walletStore
/**
 * Local types
 */
type SendTransactionParams = {
  outAddress: string
  outValue: number
}
type RankOutput = {
  sentiment: ScriptChunkSentimentUTF8
  platform: ScriptChunkPlatformUTF8
  profileId: string
  postId?: string
}
type RankTransactionParams = {
  ranks: RankOutput[]
  voteAmountSats: string
}
/** Object describing a UTXO in the wallet's UTXO cache */
type Utxo = {
  /** Value of the UTXO in satoshis */
  value: string
  /** Height of the UTXO in the blockchain, -1 if in mempool */
  height: number
  /** Whether the UTXO is a coinbase, i.e. from a block reward */
  isCoinbase: boolean
}
/** In-memory UTXO cache, where key is `${txid}_${outIdx}` and value is `Utxo` object */
type UtxoCache = Map<string, Utxo>

type Wallet = {
  seedPhrase: string
  xPrivkey: HDPrivateKey
  signingKey: PrivateKey
  address: Address
  script: Script
  utxos: UtxoCache
  balance: WalletBalance
  tipHeight: number
  tipHash: string
  /** Timestamp of the tip block (DEV-669 chain state) */
  tipTimestamp: number
  /** Chronik-served median-time-past of the tip block (DEV-669) */
  medianTimestamp: number
}
/**
 * Static methods used by popup and potentially elsewhere
 */
class WalletTools {
  /**
   *
   * @param text
   * @param privateKey
   * @returns
   */
  static signMessage(text: string, privateKey: string) {
    const message = new Message(text)
    return message.sign(PrivateKey.fromWIF(privateKey))
  }
  /**
   *
   * @param text
   * @param address
   * @param signature
   * @returns
   */
  static verifyMessage(
    text: string,
    address: Address | string,
    signature: string,
  ) {
    const message = new Message(text)
    return message.verify(address, signature)
  }
  /**
   * Returns `true` if Lotus address is valid, `false` otherwise
   * @param address `Address` object or string in XAddress format
   * @returns {boolean}
   */
  static isValidAddress(address: Address | string): boolean {
    return Address.isValid(
      address instanceof Address ? address.toXAddress() : address,
    )
  }
}
/**
 * Utility class for building and deriving wallet components from seed phrases.
 * Handles creation of HD wallets, signing keys, addresses and scripts following BIP44.
 */
class WalletBuilder {
  /**
   * Takes a seed phrase string and builds a complete wallet state object containing:
   * - The original seed phrase
   * - Extended private key (xpriv)
   * - Private key in WIF format for signing
   * - Public address in XAddress format
   * - Payment script in hex and raw data formats
   * - Empty UTXO cache
   * - Zero balance
   *
   * @param seedPhrase - BIP39 mnemonic seed phrase string
   * @returns {WalletState} Complete wallet state object
   */
  static buildWalletState = (seedPhrase: string): WalletState => {
    const mnemonic = new Mnemonic(seedPhrase)
    const hdPrivkey = this.hdPrivkeyFromMnemonic(mnemonic)
    const signingKey = this.deriveSigningKey(hdPrivkey)
    const address = signingKey.toAddress()
    const script = this.scriptFromAddress(address)
    const utxos: UtxoCache = new Map()
    const balance: WalletBalance = {
      total: '0',
      spendable: '0',
    }

    assert(mnemonic, 'unable to get Mnemonic from seedPhrase')
    assert(hdPrivkey, 'unable to generate HDPrivateKey from Mnemonic')
    assert(signingKey, 'unable to derive PrivateKey from HDPrivateKey')
    assert(script, 'unable to parse Script from PrivateKey/Address')

    return {
      seedPhrase: mnemonic.toString(),
      xPrivkey: hdPrivkey.toString(),
      signingKey: signingKey.toWIF(),
      address: address.toXAddress(),
      scriptPayload: script.getData().toString('hex'),
      scriptHex: script.toHex(),
      utxos: serialize(utxos),
      balance,
      tipHeight: 0,
      tipHash: '',
      tipTimestamp: 0,
      medianTimestamp: 0,
    }
  }
  /** Generates a new random BIP39 mnemonic phrase */
  static newMnemonic = () => new Mnemonic() as Mnemonic
  /** Validates if the `seedPhrase` string is a valid BIP39 mnemonic */
  static isValidSeedPhrase = (seedPhrase: string) =>
    Mnemonic.isValid(seedPhrase)
  /** Creates a `Mnemonic` object from a seed phrase string */
  static mnemonicFromSeedPhrase = (seedPhrase: string) =>
    new Mnemonic(seedPhrase) as Mnemonic
  /** Derives an `HDPrivateKey` from a mnemonic object */
  static hdPrivkeyFromMnemonic = (mnemonic: Mnemonic) =>
    HDPrivateKey.fromSeed(mnemonic.toSeed())
  /** Derives a signing key from an `HDPrivateKey` following BIP44 derivation path */
  static deriveSigningKey = (hdPrivkey: HDPrivateKey, path?: string) =>
    hdPrivkey
      .deriveChild(WALLET_BIP44_PURPOSE, true)
      .deriveChild(WALLET_BIP44_COINTYPE, true)
      .deriveChild(0, true)
      .deriveChild(0)
      .deriveChild(0).privateKey
  /** Creates a `Script` object from an address string or `Address` object */
  static scriptFromAddress = (address: string | Address) =>
    Script.fromAddress(address) ?? null
  /** Creates a `Script` object from a script string */
  static scriptFromString = (script: string) => Script.fromString(script)
}
/**
 * WalletManager handles wallet operations like sending Lotus, submitting RANK votes,
 * and managing UTXOs. It maintains a websocket connection to Chronik for real-time
 * updates and provides access to wallet data like seed phrase, signing keys, and balance.
 *
 * v2 rebuild (DEV-557): the manager composes four subsystems, each unit
 * tested on its own:
 * - wallet-signing: every send, vote, and consolidation signs through one
 *   ADR 004 funnel (chain anchor and fork id gates per send, SIGHASH_ALL
 *   only).
 * - wallet-queue: one serialized event queue; every websocket event,
 *   popup operation, and periodic reconciliation runs strictly one at a
 *   time.
 * - wallet-utxo: outpoint keys and coinbase maturity.
 * - wallet-lifecycle: the websocket keep-alive supervisor.
 *
 * The characterization suite in `__tests__/characterization-*.test.ts`
 * pins this class's externally observed behavior (crafting shapes, input
 * selection, fee semantics, maturity) against the v1 implementation; the
 * pinned v1 sharp edges are carried deliberately, each with a comment at
 * its site.
 */
class WalletManager {
  private chronik!: ChronikClient
  private ws!: WsEndpoint
  private scriptEndpoint!: ScriptEndpoint
  private wallet!: Wallet
  /** The websocket keep-alive supervisor started by `init` */
  private wsPing?: WsPingSupervisor
  /** Set once `init` has built the full runtime; drives re-init teardown */
  private initialized = false
  /** Serialized queue: every wallet event runs strictly one at a time */
  public queue: EventQueue
  /** */
  constructor() {
    this.queue = emptyWalletEventQueue()
  }
  /** 12-word backup/restore seed phrase */
  get seedPhrase() {
    return this.wallet?.seedPhrase
  }
  /** Private key of wallet spending address in WIF format */
  get signingKey() {
    return this.wallet?.signingKey.toWIF()
  }
  /** 20-byte public key hash to register Chronik `ScriptEndpoint` */
  get scriptPayload() {
    return this.wallet?.script.getData().toString('hex')
  }
  /** Hex-encoded output script for various bitcore-lib-xpi operations */
  get scriptHex() {
    return this.wallet?.script.toHex()
  }
  /** All balances of the wallet in satoshis, calculated from UTXO cache */
  get balance(): WalletBalance {
    let total = 0n
    let spendable = 0n
    for (const [outpoint, utxo] of this.wallet?.utxos?.entries() ?? []) {
      const value = BigInt(utxo.value)
      total += value
      // UTXO is spendable if it is a coinbase buried under 100 blocks
      // or it is not a coinbase transaction
      if (this.isUtxoSpendable(parseOutpointKey(outpoint))) {
        spendable += value
      }
    }
    return {
      total: total.toString(),
      spendable: spendable.toString(),
    }
  }
  /** Set the total balance of the wallet in satoshis */
  set balance(value: WalletBalance) {
    this.wallet.balance = value
  }
  /** List of outpoints in the wallet's UTXO cache */
  get outpoints() {
    const outpoints: OutPoint[] = []
    this.wallet?.utxos?.forEach((_value, outpoint) => {
      outpoints.push(parseOutpointKey(outpoint))
    })
    return outpoints
  }
  /** List of outpoints in the wallet's UTXO cache sorted by value ascending */
  get outpointsSortedByValue(): OutPoint[] {
    return Array.from(this.wallet?.utxos?.entries() ?? [])
      .map(([outpoint, utxo]) => ({
        outpoint: parseOutpointKey(outpoint),
        value: BigInt(utxo.value),
      }))
      .sort((first, second) =>
        first.value < second.value ? -1 : first.value > second.value ? 1 : 0,
      )
      .map(({ outpoint }) => outpoint)
  }
  /** True if the UTXO cache is too big for all Lotus to be sent in a single transaction */
  get needsUtxoConsolidation(): boolean {
    // Carried v1 defect (characterization: __tests__/characterization-send.test.ts):
    // this trigger can never fire. It estimates a tx spending the whole
    // balance, but buildSendTxShape pops inputs until that estimate is
    // BELOW WALLET_MAX_TX_SIZE, and this getter only fires on >=, so the
    // answer is always false. DEV-559 decision (W4, popup rebuild): the
    // real policy stays undecided on purpose. Consolidation is a
    // user-invoked action (the Settings page's "Consolidate wallet"
    // affordance drives `popup:defragWallet`); no automatic trigger is
    // wired, and this getter is retained only as the documented surface
    // for a future wave that decides when a wallet SHOULD be told it
    // needs consolidation.
    if (this.balance.total === '0') {
      return false
    }
    // craft a transaction with the full balance to see if it's too big
    const [tx] = this.buildSendTxShape(
      this.wallet.address,
      Number(this.balance.total),
    )
    return tx.estimatedSize >= WALLET_MAX_TX_SIZE
  }
  /**
   * Blockchain state (the tip block: height, hash, timestamp, and
   * chronik's node-served median-time-past), updated by
   * `handleWsBlockConnected` and the chain-state resyncs. This getter is
   * the RAM copy the chain-anchor gate reads (DEV-669): the manager
   * hands it to the gate as a getter at init.
   */
  get chainState(): ChainState {
    return {
      tipHeight: this.wallet.tipHeight,
      tipHash: this.wallet.tipHash,
      tipTimestamp: this.wallet.tipTimestamp,
      medianTimestamp: this.wallet.medianTimestamp,
    }
  }
  /** Set the blockchain state from the Chronik API */
  set chainState({
    tipHeight,
    tipHash,
    tipTimestamp,
    medianTimestamp,
  }: ChainState) {
    this.wallet.tipHeight = tipHeight
    this.wallet.tipHash = tipHash
    this.wallet.tipTimestamp = tipTimestamp
    this.wallet.medianTimestamp = medianTimestamp
  }
  /** Wallet state that gets saved to localStorage when changed */
  get mutableWalletState(): MutableWalletState {
    return {
      utxos: serialize(this.wallet.utxos),
      balance: this.balance,
    }
  }
  /** Wallet state that gets sent to popup UI and potentially used elsewhere */
  get uiWalletState(): UIWalletState {
    return {
      address: this.wallet.address.toXAddress(),
      scriptPayload: this.wallet.script.getData().toString('hex'),
      scriptHex: this.wallet.script.toHex(),
      utxos: serialize(this.wallet.utxos),
      balance: this.balance,
      tipHeight: this.wallet.tipHeight,
      tipHash: this.wallet.tipHash,
    }
  }
  /** Complete wallet state */
  get walletState(): WalletState {
    return {
      seedPhrase: this.wallet.seedPhrase,
      xPrivkey: this.wallet.xPrivkey.toString(),
      signingKey: this.wallet.signingKey.toWIF(),
      address: this.wallet.address.toXAddress(),
      scriptPayload: this.wallet.script.getData().toString('hex'),
      scriptHex: this.wallet.script.toHex(),
      utxos: serialize(this.wallet.utxos),
      balance: this.balance,
      tipHeight: this.wallet.tipHeight,
      tipHash: this.wallet.tipHash,
      tipTimestamp: this.wallet.tipTimestamp,
      medianTimestamp: this.wallet.medianTimestamp,
    }
  }
  /**
   * Initializes the wallet by:
   * 1. Loading saved wallet state from localStorage
   * 2. Reconstructing wallet object from saved state
   * 3. Wiring the chain-anchor gate to this manager's chain-state getter
   * 4. Initializing Chronik API client, script endpoint and WebSocket
   * 5. Resyncing the chain state against the REST tip (DEV-669)
   * 6. Resetting UTXO cache and saving updated wallet state
   * 7. Setting up WebSocket subscription for wallet script
   * 8. Starting the websocket keep-alive supervisor (wallet-lifecycle)
   *
   * A previous init attempt that died mid-way is torn down first, so the
   * call is safe to repeat (the runtime is rebuilt, never duplicated).
   * @throws {Error} If no wallet state is found in localStorage
   * @returns {Promise<void>} Promise that resolves when initialization is complete
   */
  async init(): Promise<void> {
    if (this.initialized) {
      await this.deinit()
    }
    const walletState = await loadWalletState()
    if (!walletState) {
      throw new Error(
        'tried to initialize wallet, but no wallet state saved to localStorage',
      )
    }
    // validate balance data from localStorage
    // this is a hack to support old wallet state format
    if (typeof walletState.balance === 'string') {
      walletState.balance = {
        total: '0',
        spendable: '0',
      } as WalletBalance
    }
    // initialize the wallet from the existing state
    this.wallet = {
      seedPhrase: walletState.seedPhrase,
      xPrivkey: HDPrivateKey.fromString(walletState.xPrivkey),
      signingKey: PrivateKey.fromWIF(walletState.signingKey),
      address: Address.fromString(walletState.address),
      script: Script.fromString(walletState.scriptHex),
      utxos: deserialize(walletState.utxos) as UtxoCache,
      balance: walletState.balance,
      tipHeight: walletState.tipHeight,
      tipHash: walletState.tipHash,
      tipTimestamp: walletState.tipTimestamp,
      medianTimestamp: walletState.medianTimestamp,
    }
    // The chain-anchor gate (utils/chain-anchor) reads THIS manager's
    // chain-state getter — the RAM copy kept fresh by the resyncs below
    // and by BlockConnected — so a send resolves the gate with no
    // network round-trip (DEV-669).
    setChainAnchorTipStateSource(() => this.chainState)
    // initialize Chronik API, scriptEndpoint, and WebSocket
    this.chronik = new ChronikClient(WALLET_CHRONIK_URL)
    this.scriptEndpoint = this.chronik.script('p2pkh', this.scriptPayload)
    this.ws = this.chronik.ws({
      autoReconnect: true,
      onConnect: () =>
        console.log(`chronik websocket connected`, this.ws.ws?.url),
      onMessage: this.handleWsMessage,
      onError: e => {
        // Errors are logged only: a socket that actually died is handled
        // by the keep-alive supervisor, and the client's autoReconnect
        // resubscribes stored subscriptions when the connection returns.
        console.error('chronik websocket error', e)
      },
      onEnd: e => {
        console.error('chronik websocket ended abruptly', e)
      },
      onReconnect: this.handleWsReconnect,
    })
    // resync the chain state against the REST tip: the persisted copy is
    // as fresh as the last persist (the service worker's RAM dies with
    // it), so every init refreshes tip height, hash, timestamp, and the
    // node-served median-time-past before the wallet serves (DEV-669).
    await this.updateChainState()
    // reconcile wallet state by removing spent UTXOs and adding new UTXOs
    await this.resetUtxoCache()
    // Save mutable wallet state
    await saveMutableWalletState(this.mutableWalletState)
    // await WebSocket online state and set up subscription for wallet script
    await this.ws.waitForOpen()
    this.wsSubscribeP2PKH(this.scriptPayload)
    // Start the keep-alive supervisor: reopen a dying socket and hand
    // every tick to the wallet as a queued reconciliation. A reopen
    // bypasses the client's own retry path, so it resyncs the chain state
    // before the reconciliation. The queue serializes the work, so a tick
    // is never dropped mid-drain.
    this.wsPing = startWsPingSupervisor({
      ws: this.ws,
      onTick: reopened => {
        if (reopened) {
          this.queue.pending.push([this.updateChainState, undefined])
        }
        this.queue.pending.push([this.reconcileWalletState, undefined])
        return this.processEventQueue()
      },
    })
    this.initialized = true
  }
  /** Shutdown all active sockets, listeners, and the keep-alive supervisor */
  deinit = async (): Promise<void> => {
    this.initialized = false
    this.wsPing?.stop()
    this.wsPing = undefined
    if (this.ws) {
      try {
        this.wsUnsubscribeP2PKH(this.scriptPayload)
      } catch (e) {
        // deinit must always reach `close`, subscription state included
        console.warn('deinit: websocket unsubscribe failed', e)
      }
      this.ws.close()
    }
    // The gate's chain-state source pointed at this manager's RAM copy;
    // with no live manager runtime left, later gate calls degrade to the
    // offline wall-clock fallback until the next `init` wires a fresh
    // source.
    setChainAnchorTipStateSource(null)
  }
  /**
   * Resync the wallet's chain state against the REST tip: one
   * blockchainInfo fetch for the tip hash and height, then one tip-block
   * fetch for its timestamp and chronik's node-served median-time-past.
   * Run at init, on websocket reconnect, and on a block disconnect
   * (DEV-669).
   */
  private updateChainState = async () => {
    const blockchainInfo = await this.chronik.blockchainInfo()
    const tipBlock = await this.chronik.block(blockchainInfo.tipHash)
    this.chainState = {
      tipHeight: blockchainInfo.tipHeight,
      tipHash: blockchainInfo.tipHash,
      tipTimestamp: Number(tipBlock.blockInfo.timestamp),
      medianTimestamp: Number(tipBlock.blockDetails.medianTimestamp),
    }
    return await saveChainState(this.chainState)
  }
  /**
   * Handle incoming websocket messages from Chronik by queuing the right
   * handler and starting (or joining) the queue drain. Handlers run
   * strictly one at a time, so a block event can never interleave with a
   * mempool event or a broadcast reconciliation.
   * @param msg WebSocket message from Chronik
   * @returns {void} Nothing
   */
  private handleWsMessage = async (msg: SubscribeMsg): Promise<void> => {
    switch (msg.type) {
      case 'AddedToMempool':
        this.queue.pending.push([this.handleWsAddedToMempool, msg.txid])
        break
      case 'RemovedFromMempool':
        this.queue.pending.push([this.handleWsRemovedFromMempool, msg.txid])
        break
      case 'Confirmed':
      case 'Reorg':
        this.queue.pending.push([this.handleWsConfirmedOrReorg, msg.txid])
        break
      case 'BlockConnected':
        this.queue.pending.push([this.handleWsBlockConnected, msg.blockHash])
        break
      case 'BlockDisconnected':
        // A reorg removed a block: the ws payload carries only the
        // removed hash, so the chain state resyncs against the REST tip.
        this.queue.pending.push([this.handleWsBlockDisconnected, undefined])
        break
      default:
        // always return when no handler to push to queue
        return
    }
    // Drain the queue (a no-op when a drain is already running; that
    // drain picks up everything pushed so far)
    return this.processEventQueue()
  }
  /**
   * Handle the websocket reconnecting: resync the chain state and
   * rebuild the UTXO cache through the queue. The chronik client
   * resubscribes every stored subscription on reconnect (failoverProxy
   * connectWs), so the chain state (blocks missed while disconnected)
   * and the cache are what is stale.
   */
  private handleWsReconnect = async (): Promise<void> => {
    console.warn('chronik websocket reconnected')
    this.queue.pending.push([this.resyncAfterReconnect, undefined])
    return this.processEventQueue()
  }
  /** Queued chain-state resync + UTXO-cache rebuild after a reconnect */
  private resyncAfterReconnect: EventProcessor = async () => {
    await this.updateChainState()
    await this.resetUtxoCache()
  }
  /**
   * Handles when a block is disconnected from the chain (a reorg): the
   * ws payload carries only the removed hash, so the chain state
   * resyncs against the REST tip (DEV-669).
   */
  private handleWsBlockDisconnected: EventProcessor = async () => {
    await this.updateChainState()
  }
  /**
   * Starts (or joins) the queue drain. The drain lives in wallet-queue
   * and is the only place events execute.
   */
  private processEventQueue = async (): Promise<void> =>
    drainEventQueue(this.queue)
  /**
   * Queue one wallet operation and await its answer. Popup sends, votes,
   * and consolidations enter the same serialized queue as websocket
   * events and periodic reconciliation, so they cannot interleave with a
   * draining handler; the caller receives the handler's return value, or
   * the error it threw.
   * @param processor The queued wallet handler to run
   * @param data The handler's input payload
   * @returns The handler's return value
   */
  enqueueOperation = async <T>(
    processor: EventProcessor,
    data: EventData,
  ): Promise<T> => {
    let resolve!: (value: T) => void
    let reject!: (reason?: unknown) => void
    const settlement = new Promise<T>((res, rej) => {
      resolve = res
      reject = rej
    })
    this.queue.pending.push([
      async queuedData => {
        try {
          resolve((await processor(queuedData)) as T)
        } catch (e) {
          reject(e)
        }
      },
      data,
    ])
    // Start (or join) the drain; a busy queue picks the event up itself
    void this.processEventQueue()
    return settlement
  }
  /**
   * Handles submitting a RANK vote transaction from the popup UI
   * @param data The RANK transaction parameters containing platform, profileId, sentiment, and optional postId/comment
   * @returns {Promise<string|null>} The transaction ID if successful, undefined otherwise
   */
  handlePopupSubmitRankVote: EventProcessor = async (
    data: EventData,
  ): Promise<string> => {
    const { ranks, voteAmountSats } = data as RankTransactionParams
    // craft and send RANK tx
    const [tx, spentInputs] = await this.craftRankTx(ranks, voteAmountSats)
    // send tx
    const txid = await this.broadcastTx(tx.toBuffer())
    // remove the spent inputs from the wallet's UTXO cache
    this.reconcileSpentUtxos(spentInputs)
    // return the txid
    return txid
  }
  /**
   * Handles sending Lotus tokens from the popup UI
   * @param data The send transaction parameters containing output address and value
   * @returns {Promise<string|null>} The transaction ID if successful, undefined otherwise
   */
  handlePopupSendLotus: EventProcessor = async (
    data: EventData,
  ): Promise<string> => {
    const { outAddress, outValue } = data as SendTransactionParams
    // craft and send the give tx
    const [tx, spentInputs] = await this.craftSendTx(outAddress, outValue)
    console.log('crafted spend tx', tx.toJSON())
    // send tx
    const txid = await this.broadcastTx(tx.toBuffer())
    // remove the spent inputs from the wallet's UTXO cache
    this.reconcileSpentUtxos(spentInputs)
    // return the txid
    return txid
  }
  /**
   * Handles defragmenting the wallet's UTXO set (i.e. reducing the number of UTXOs)
   * @returns {Promise<string[]>} The transaction IDs if successful, undefined otherwise
   */
  handlePopupDefragWallet: EventProcessor = async (): Promise<string[]> => {
    // craft and send the consolidation tx
    const { txids, spentInputs } = await this.consolidateUtxos()
    // remove the spent inputs from the wallet's UTXO cache
    this.reconcileSpentUtxos(spentInputs)
    // return the txids
    return txids
  }
  /**
   * Handles when a transaction is added to the mempool that pays to this wallet's address
   * @param data String containing the transaction ID (txid) of the mempool transaction
   * @returns void after updating the wallet's balance and UTXO cache if applicable
   */
  private handleWsAddedToMempool: EventProcessor = async (data: EventData) => {
    const txid = data as string
    const tx = await this.chronik.tx(txid)
    // Marker-excluding scan (pure util, unit tested in __tests__/marker.test.ts):
    // the ADR 004 split marker (value -2, always the last output) is never
    // a payment to this wallet; already-cached outpoints are skipped; the
    // first wallet output wins.
    const receiveIdx = firstWalletReceiveIndex(tx, this.scriptHex, i =>
      this.wallet.utxos.has(outpointKey({ txid, outIdx: i })),
    )
    if (receiveIdx === null) return
    const outpoint = outpointKey({ txid, outIdx: receiveIdx })
    // `receiveIdx` is a valid index into `tx.outputs` returned by the scan
    const output = tx.outputs[receiveIdx]!
    console.log(
      `AddedToMempool: received ${toXPI(output.value)} Lotus, saving utxo to cache`,
    )
    // calculate total balance with new output
    const balance = BigInt(this.balance.total)
    const value = BigInt(output.value)
    // add new data to wallet state
    this.balance.total = (balance + value).toString()
    // height is -1 for mempool utxos
    this.wallet.utxos.set(outpoint, {
      value: output.value,
      height: -1,
      isCoinbase: tx.isCoinbase,
    })
    // save mutable wallet state to localStorage and return
    return await saveMutableWalletState(this.mutableWalletState)
  }
  /**
   * Handles when a transaction is removed from the mempool
   * @param data String containing the transaction ID (txid) of the removed transaction
   * @returns void after updating the wallet's UTXO cache if applicable
   */
  private handleWsRemovedFromMempool: EventProcessor = async (
    data: EventData,
  ) => {
    const txid = data as string
    const tx = await this.chronik.tx(txid)
    for (let i = 0; i < tx.outputs.length; i++) {
      const outpoint = outpointKey({ txid, outIdx: i })
      const utxo = this.wallet.utxos.get(outpoint)
      if (utxo) {
        console.log(`RemovedFromMempool: removing utxo ${outpoint}`)
        this.wallet.utxos.delete(outpoint)
        // save mutable wallet state to localStorage and return
        return await saveMutableWalletState(this.mutableWalletState)
      }
    }
  }
  /**
   * Handles when a transaction is confirmed in the blockchain
   * @param data String containing the transaction ID (txid) of the confirmed transaction
   * @returns void after updating the wallet's UTXO cache if applicable
   */
  private handleWsConfirmedOrReorg: EventProcessor = async (
    data: EventData,
  ) => {
    const txid = data as string
    const tx = await this.chronik.tx(txid)
    for (let i = 0; i < tx.outputs.length; i++) {
      const outpoint = outpointKey({ txid, outIdx: i })
      const utxo = this.wallet.utxos.get(outpoint)
      if (utxo) {
        console.log(`Confirmed: updating utxo ${outpoint}`)
        this.wallet.utxos.set(outpoint, {
          // keep the same value
          value: utxo.value,
          // update the height
          height: tx.block?.height ?? -1,
          isCoinbase: tx.isCoinbase,
        })
        // save mutable wallet state to localStorage and return
        // we don't need to process any more outputs from the tx
        return await saveMutableWalletState(this.mutableWalletState)
      }
    }
  }
  /**
   * Handles when a block is connected to the blockchain
   * @param data String containing the block hash
   * @returns void after updating the wallet's tip height, hash,
   * timestamp, and the node-served median-time-past
   */
  private handleWsBlockConnected: EventProcessor = async (data: EventData) => {
    const blockHash = data as string
    // The ws payload carries the block hash only, so this REST fetch
    // serves the whole tip block state: height and timestamp from
    // blockInfo, chronik's node-computed median-time-past from
    // blockDetails (DEV-669).
    const block = await this.chronik.block(blockHash)
    console.log(
      `BlockConnected: updating tip height to ${block.blockInfo.height} with tipHash ${blockHash}`,
    )
    this.chainState = {
      tipHeight: block.blockInfo.height,
      tipHash: blockHash,
      tipTimestamp: Number(block.blockInfo.timestamp),
      medianTimestamp: Number(block.blockDetails.medianTimestamp),
    }
    // save blockchain state to localStorage and return
    return await saveChainState(this.chainState)
  }
  /**
   * Reconciles the wallet's state by removing spent UTXOs and updating the balance
   * @param spentInputs The list of spent UTXOs to reconcile
   * @returns void after updating the wallet's balance and UTXO cache
   */
  private reconcileSpentUtxos = (spentInputs: OutPoint[]) => {
    let total = BigInt(this.balance.total)
    let spendable = BigInt(this.balance.spendable)
    for (const { txid, outIdx } of spentInputs) {
      const outpoint = outpointKey({ txid, outIdx })
      const utxo = this.wallet.utxos.get(outpoint)
      if (utxo) {
        total -= BigInt(utxo.value)
        spendable -= BigInt(utxo.value)
        this.wallet.utxos.delete(outpoint)
      }
    }
    this.balance = {
      total: total.toString(),
      spendable: spendable.toString(),
    }
  }
  /**
   * Reconciles the wallet's state against the Chronik API: drops UTXOs
   * chronik no longer reports as unspent, adds UTXOs the cache is
   * missing, and persists the cache. Balances are derived from the cache
   * (the `balance` getter), so the persisted balance is exactly what the
   * cache implies; v1's separate running total/spendable bookkeeping is
   * gone (DEV-557).
   */
  private reconcileWalletState = async (): Promise<void> => {
    // Validate UTXO set against Chronik API, remove spent UTXOs from cache
    for await (const spent of this.validateUtxos()) {
      const outpoint = outpointKey(spent)
      if (this.wallet.utxos.delete(outpoint)) {
        console.log(`removing spent utxo ${outpoint} from cache`)
      }
    }
    // Fetch missing UTXOs from Chronik API, add to cache
    for await (const utxo of this.fetchScriptUtxoSet()) {
      const outpoint = outpointKey(utxo.outpoint)
      if (!this.wallet.utxos.has(outpoint)) {
        console.log(`adding new utxo ${outpoint} to cache`)
        this.wallet.utxos.set(outpoint, {
          value: utxo.value,
          height: utxo.blockHeight,
          isCoinbase: utxo.isCoinbase,
        })
      }
    }
    // save mutable wallet state (derived balances included) to localStorage
    await saveMutableWalletState(this.mutableWalletState)
  }
  /**
   * Resets the UTXO cache to the complete UTXO set from the Chronik API.
   * Used at init and after a websocket reconnect (queued either way).
   * @returns {Promise<void>}
   */
  private resetUtxoCache = async (): Promise<void> => {
    // clear wallet balance and UTXO cache
    console.log('resetting UTXO cache')
    this.wallet.utxos.clear()
    // fetch and store the complete UTXO set
    for await (const utxo of this.fetchScriptUtxoSet()) {
      const outpoint = outpointKey(utxo.outpoint)
      console.log(`adding utxo ${outpoint} to cache`)
      this.wallet.utxos.set(outpoint, {
        value: utxo.value,
        height: utxo.blockHeight,
        isCoinbase: utxo.isCoinbase,
      })
    }
    // refresh the stored balance copy from the derived getter (the cache
    // is the single source of truth; the stored copy is v1 carryover)
    this.balance = this.balance
    console.log('UTXO cache reset complete')
  }
  /**
   * Generator function that validates the wallet's UTXOs against the Chronik API.
   * Yields any invalid outpoints that should be removed from the wallet's UTXO set.
   * An outpoint is considered invalid if:
   * - The transaction doesn't exist
   * - The output index doesn't exist
   * - The output has been spent
   * @returns {AsyncIterable<OutPoint>} Generator yielding invalid outpoints
   */
  private async *validateUtxos(): AsyncIterable<OutPoint> {
    const results = await this.chronik.validateUtxos(this.outpoints)
    for (let i = 0; i < results.length; i++) {
      const outpoint = this.outpoints[i]
      if (!outpoint) {
        continue
      }
      const { txid, outIdx } = outpoint
      // `results[i]` is defined: `i` is indexed inside the `results.length` loop bound
      const { state } = results[i]!
      switch (state) {
        case 'NO_SUCH_OUTPUT':
        case 'NO_SUCH_TX':
        case 'SPENT':
          // remove invalid utxo from cache
          yield { txid, outIdx }
      }
    }
  }
  /**
   * Fetches the complete UTXO set for the wallet's script from the Chronik API.
   *
   * This generator function:
   * 1. Queries the Chronik scriptEndpoint for all UTXOs associated with the wallet's script
   * 2. Yields each UTXO for the caller to cache
   *
   * Any errors during the API call are logged but not thrown, as UTXO fetching
   * is considered non-critical for wallet operation.
   *
   * @returns {AsyncIterable<Utxo>} Generator yielding chronik UTXOs
   */
  private async *fetchScriptUtxoSet(): AsyncIterable<ChronikUtxo> {
    try {
      const result = await this.scriptEndpoint.utxos()
      if (!result.length) {
        return
      }
      // `result` has a first element: the `result.length` guard above returned otherwise
      const [{ utxos }] = result as [ScriptUtxos]
      for (const utxo of utxos) {
        yield utxo
      }
    } catch (e) {
      console.error('fetchScriptUtxoSet', e)
      // no need for special error handling here
      // we have bigger problems if we get here
    }
  }
  /**
   * Broadcasts a transaction to the Chronik API
   * @param tx The transaction to broadcast
   * @returns The transaction ID if successful, null otherwise
   */
  private broadcastTx = async (txBuf: Buffer): Promise<string> => {
    const result = await this.chronik.broadcastTx(txBuf)
    return result.txid
  }
  /**
   * Subscribes to the Chronik API with the given `scriptPayload`
   * @param scriptPayload The script payload to subscribe to
   * @returns {void}
   */
  private wsSubscribeP2PKH = (scriptPayload: string): void =>
    this.ws.subscribe('p2pkh', scriptPayload)
  /**
   * Unsubscribes from the Chronik API with the given `scriptPayload`
   * @param scriptPayload The script payload to unsubscribe from
   * @returns {void}
   */
  private wsUnsubscribeP2PKH = (scriptPayload: string): void =>
    this.ws.unsubscribe('p2pkh', scriptPayload)
  /**
   * Crafts a RANK output with the given parameters
   * @param satoshis The value for the output, in satoshis
   * @param sentiment The sentiment for the output
   * @param platform The platform for the output
   * @param profileId The profile ID for the output
   * @param postId The post ID for the output
   * @param comment The comment for the output
   * @returns {Transaction.Output} The crafted RANK output
   */
  private craftRankOutput = ({
    satoshis,
    sentiment,
    platform,
    profileId,
    postId,
    comment,
  }: {
    satoshis: number
    sentiment: ScriptChunkSentimentUTF8
    platform: ScriptChunkPlatformUTF8
    profileId: string
    postId?: string
    comment?: string
  }): Output => {
    const sentimentBuf = toSentimentOpCode(sentiment)
    const platformBuf = toPlatformBuf(platform)
    // Carried v1 behavior, pinned in the characterization suite
    // (characterization-rank-opreturn.test.ts): the profileId is
    // lowercased before encoding, so mixed-case input silently becomes
    // lowercase on-chain. Preserving case would change the on-chain bytes
    // the dashboard indexer and explorer parse; that is a protocol
    // decision owned with the indexer, not a wallet-wave cleanup.
    const profileIdBuf = toProfileIdBuf(platform, profileId.toLowerCase())
    if (!sentimentBuf || !platformBuf || !profileIdBuf) {
      throw new Error('Invalid RANK output parameters')
    }
    const script = new Script('')
    script.add('OP_RETURN')
    script.add(BufferUtil.from('RANK'))
    // Add sentiment opcode
    script.add(sentimentBuf)
    // Add platform byte
    script.add(platformBuf)
    // Add LOWERCASE profileId bytes
    script.add(profileIdBuf)
    // Add postId bytes if applicable
    if (postId) {
      // Carried v1 behavior, pinned in the characterization suite:
      // toPostIdBuf emits the twitter postId as variable-length
      // big-endian hex, which the SDK's own fromScriptRANK decoder cannot
      // read back (RangeError). Padding it to a fixed width would change
      // on-chain bytes the indexer parses; same protocol decision as the
      // profileId case above.
      const postIdBuf = toPostIdBuf(platform, postId)
      if (postIdBuf) {
        script.add(postIdBuf)
      }
    }
    // TODO: some additional script stuff here

    return new Output({ satoshis, script })
  }
  /**
   * Crafts a RANK transaction with the given parameters
   * @param param0 The parameters for the RANK transaction
   * @returns {Transaction} The crafted RANK transaction
   */
  private craftRankTx = async (
    ranks: RankOutput[],
    voteAmountSats: string,
  ): Promise<[Transaction, OutPoint[]]> => {
    const tx = new Transaction()
    // track the inputs used in the tx
    const spentInputs: OutPoint[] = []
    const paidValue = Number(voteAmountSats)
    // Fee params and the RANK outputs stand before the gather loop so the
    // per-input size estimate includes every output and the change output
    tx.feePerByte(2)
    tx.change(this.wallet.address)
    // Add the paid RANK output to the tx
    const paidRankOutput = ranks.shift()!
    tx.addOutput(
      this.craftRankOutput({
        satoshis: paidValue,
        ...paidRankOutput,
      }),
    )
    // Add neutral RANK outputs to the tx
    for (const rank of ranks) {
      tx.addOutput(
        this.craftRankOutput({
          satoshis: 0,
          ...rank,
        }),
      )
    }
    // gather utxos until the inputs cover the paid vote plus the estimated fee
    for (const { txid, outIdx } of this.outpoints) {
      // skip non-spendable UTXOs
      if (!this.isUtxoSpendable({ txid, outIdx })) {
        continue
      }
      const utxo = this.wallet.utxos.get(outpointKey({ txid, outIdx }))!
      tx.addInput(
        new PublicKeyHashInput({
          prevTxId: txid,
          outputIndex: outIdx,
          output: new Output({
            satoshis: utxo.value,
            script: this.scriptHex,
          }),
          script: this.wallet.script,
        }),
      )
      spentInputs.push({ txid, outIdx })
      // Refresh the change output for the new size, then stop once the
      // inputs cover the vote amount plus the estimated fee
      tx.feePerByte(2)
      if (tx.inputAmount > paidValue + tx.estimatedSize * 2) {
        break
      }
    }

    // Finalize tx
    // ADR 004 rule 1, gated to the activation (DEV-630): the split
    // marker rides a rank vote only while the chain-anchor and
    // split-marker rule is active. The pre-activation node rejects the
    // marker's -2 output outright (bad-txns-vout-negative), so an early
    // vote carries no marker and the SDK slots the change output in
    // last; once active, the marker is the final output and its -2 is
    // excluded from the value sums.
    if (await chainAnchorRuleActive()) {
      tx.addSplitMarker()
    }
    // Rules 2 and 3: one signing funnel for every tx path
    // (wallet-signing) — the chain anchor and fork id gates are resolved
    // per send against their own instants, and the signatures are
    // SIGHASH_ALL only.
    await signWithAdr004Gates(tx, this.wallet.signingKey)
    const verified = tx.verify()
    switch (typeof verified) {
      case 'boolean':
        return [tx, spentInputs]
      case 'string':
        throw new Error(
          `craftRankTx produced an invalid transaction: ${verified}\r\n${tx.toJSON().toString()}`,
        )
    }
  }
  /**
   * Builds the unsigned send transaction shape (inputs, payout output,
   * and, while the split-marker rule is active, the split marker last)
   * without resolving the gates or signing. Used directly for size
   * estimation by `needsUtxoConsolidation` (a sync getter the popup RPC
   * answers synchronously) and by {@link craftSendTx} for the real send,
   * which resolves the marker gate itself and passes the answer down.
   * @param outAddress The address to send the transaction to
   * @param outValue The value to send in the transaction
   * @param includeSplitMarker Whether to append the split marker; defaults
   * to true so sync size estimates stay on the safe (over-) side of the
   * activation boundary — the real pre-activation send omits the marker
   * @returns The unsigned transaction and the inputs it spends
   */
  private buildSendTxShape = (
    outAddress: string | Address,
    outValue: number,
    includeSplitMarker: boolean = true,
  ): [Transaction, OutPoint[]] => {
    const tx = new Transaction()
    // set some default tx params
    tx.feePerByte(2)
    tx.change(this.wallet.address)
    // track the inputs used in the tx
    const spentInputs: OutPoint[] = []
    // gather utxos until we have more than outValue
    for (const { txid, outIdx } of this.outpoints) {
      // skip non-spendable UTXOs
      if (!this.isUtxoSpendable({ txid, outIdx })) {
        continue
      }
      const utxo = this.wallet.utxos.get(outpointKey({ txid, outIdx }))!
      tx.addInput(
        new PublicKeyHashInput({
          prevTxId: txid,
          outputIndex: outIdx,
          output: new Output({
            satoshis: utxo.value,
            script: this.scriptHex,
          }),
          script: this.wallet.script,
        }),
      )
      spentInputs.push({ txid, outIdx })
      // don't use anymore inputs if we have enough value already
      if (tx.inputAmount > outValue) {
        break
      }
    }
    // remove inputs if the tx size is too large
    while (tx.estimatedSize > WALLET_MAX_TX_SIZE) {
      console.log(
        `tx size ${tx.estimatedSize} bytes is too large, removing last input`,
      )
      const lastInput = tx.inputs.pop()
      if (lastInput) {
        spentInputs.pop()
      }
    }
    // tx fee 2sat/byte default
    const txFee = tx.estimatedSize * 2
    tx.addOutput(
      new Output({
        satoshis: txFee > tx.inputAmount ? outValue - txFee : outValue,
        script: WalletBuilder.scriptFromAddress(outAddress),
      }),
    )
    // ADR 004 rule 1, gated to the activation (DEV-630): the marker is
    // the last output only while the chain-anchor and split-marker rule
    // is active; the pre-activation node rejects the -2 output
    // (bad-txns-vout-negative). The actual fee is computed by the SDK at
    // serialization, where the change output absorbs the marker's 34
    // bytes when it rides (the -2 value is excluded from the value
    // sums).
    if (includeSplitMarker) {
      tx.addSplitMarker()
    }
    return [tx, spentInputs]
  }

  /**
   * Crafts a send transaction with the given parameters: the unsigned
   * shape from {@link buildSendTxShape}, signed through the ADR 004
   * funnel (wallet-signing), which resolves the chain-anchor and fork-id
   * gates against the node's median time past (utils/chain-anchor) and
   * signs SIGHASH_ALL only. The split marker rides the shape only while
   * the chain-anchor and split-marker rule is active (DEV-630); this
   * async path resolves that gate and hands the answer to the sync
   * builder.
   * @param outAddress The address to send the transaction to
   * @param outValue The value to send in the transaction
   * @returns {Transaction} The crafted send transaction
   */
  private craftSendTx = async (
    outAddress: string | Address,
    outValue: number,
  ): Promise<[Transaction, OutPoint[]]> => {
    const [tx, spentInputs] = this.buildSendTxShape(
      outAddress,
      outValue,
      await chainAnchorRuleActive(),
    )
    await signWithAdr004Gates(tx, this.wallet.signingKey)
    const verified = tx.verify()
    switch (typeof verified) {
      case 'boolean':
        return [tx, spentInputs]
      case 'string':
        throw new Error(
          `craftSendTx produced an invalid transaction: ${verified}\r\n${tx.toJSON().toString()}`,
        )
    }
  }
  /**
   * Checks if a UTXO is spendable
   * @param utxo The UTXO to check
   * @returns True if the UTXO is spendable, false otherwise
   */
  private isUtxoSpendable = ({ txid, outIdx }: OutPoint): boolean => {
    const utxo = this.wallet.utxos.get(outpointKey({ txid, outIdx }))!
    if (utxo.isCoinbase) {
      // A mempool coinbase (height -1) is never mature. v1's arithmetic
      // (`tip - (-1) >= 100`) treated it as spendable from tip 99 up;
      // the rebuild closes that hole (wallet-utxo, DEV-557).
      return isCoinbaseMature(this.chainState.tipHeight, utxo.height)
    }
    return true
  }
  /**
   * Consolidates the wallet's UTXO cache by spending all low-value UTXOs
   * and reducing the total wallet UTXO set.
   * @returns {Promise<{ txids: string[], spentInputs: OutPoint[] }>} The txids of consolidation transactions and spent inputs
   */
  private consolidateUtxos = async (): Promise<{
    txids: string[]
    spentInputs: OutPoint[]
  }> => {
    // Define a threshold for "low-value" UTXOs (e.g., 0.01 XPI = 1,000,000 sats)
    const CONSOLIDATION_THRESHOLD = RANK_OUTPUT_MIN_VALUE // 100 XPI in satoshis

    // Gather all spendable low-value UTXOs
    const lowValueUtxos: { outpoint: OutPoint; utxo: Utxo }[] = []
    for (const { txid, outIdx } of this.outpoints) {
      const utxo = this.wallet.utxos.get(outpointKey({ txid, outIdx }))!
      if (
        this.isUtxoSpendable({ txid, outIdx }) &&
        BigInt(utxo.value) <= BigInt(CONSOLIDATION_THRESHOLD)
      ) {
        lowValueUtxos.push({ outpoint: { txid, outIdx }, utxo })
      }
    }

    if (lowValueUtxos.length === 0) {
      return { txids: [], spentInputs: [] }
    }

    // One marker-gate resolution for the whole run (DEV-630): every
    // chunk of one consolidation shares a shape, pre-activation chunks
    // carry no marker (the node rejects the -2 output with
    // bad-txns-vout-negative), and the fee estimate below stays on the
    // safe over-side of the boundary either way.
    const splitMarkerActive = await chainAnchorRuleActive()

    // For simplicity, consolidate all low-value UTXOs into a single transaction if possible
    // If too many inputs, split into multiple transactions
    const txids: string[] = []
    const spentInputs: OutPoint[] = []

    // We'll send the consolidated output back to our own address
    const outAddress = this.wallet.address.toString()

    for (let i = 0; i < lowValueUtxos.length; i += WALLET_MAX_TX_INPUTS) {
      const chunk = lowValueUtxos.slice(i, i + WALLET_MAX_TX_INPUTS)
      const inputs: OutPoint[] = []
      const totalValue = chunk.reduce(
        (sum, { utxo }) => sum + BigInt(utxo.value),
        0n,
      )

      // Estimate fee: 2 sat/byte, rough size estimate
      // We'll use bitcore-lib-xpi's Transaction to estimate
      const tx = new Transaction()
      for (const {
        outpoint: { txid, outIdx },
        utxo,
      } of chunk) {
        tx.addInput(
          new PublicKeyHashInput({
            prevTxId: txid,
            outputIndex: outIdx,
            output: new Output({
              satoshis: utxo.value,
              script: this.scriptHex,
            }),
            script: this.wallet.script,
          }),
        )
        inputs.push({ txid, outIdx })
      }
      // Add a dummy output to estimate size
      tx.to(outAddress, Number(totalValue))
      // A dummy split marker rides the estimate on both sides of the
      // activation boundary (ADR 004 rule 1, DEV-630): pre-activation
      // the real chunk below carries none, so the 34 marker bytes become
      // fee headroom — a safe over-estimate, never an under-cover.
      tx.addSplitMarker()
      const estimatedSize = tx.estimatedSize
      const fee = BigInt(estimatedSize * 2)
      // Remove dummy output and add real output with fee subtracted
      tx.outputs = []
      const outputValue = totalValue > fee ? totalValue - fee : 0n
      if (outputValue <= 0n) {
        // Not enough to cover fee, skip this chunk
        continue
      }
      tx.to(outAddress, Number(outputValue))
      // ADR 004 rule 1, gated to the activation (DEV-630): the split
      // marker is the last output only while the chain-anchor and
      // split-marker rule is active; its value (-2) is excluded from
      // the SDK's value sums.
      if (splitMarkerActive) {
        tx.addSplitMarker()
      }
      // Rules 2 and 3: one signing funnel for every tx path
      // (wallet-signing).
      await signWithAdr004Gates(tx, this.wallet.signingKey)
      const verified = tx.verify()
      if (verified !== true) {
        // If not valid, skip this chunk
        console.error(
          `consolidateUtxos: invalid transaction: ${verified}\r\n${tx.toJSON().toString()}`,
        )
        continue
      }
      // Broadcast the transaction
      const txid = await this.broadcastTx(tx.toBuffer())
      txids.push(txid)
      spentInputs.push(...inputs)
    }

    return { txids, spentInputs }
  }
}

export { WalletManager, WalletBuilder, WalletTools }
export type { UtxoCache }
