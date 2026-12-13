// @vitest-environment jsdom
/**
 * Render: the onboarding flow (DEV-634).
 *
 * The walk mounts the flow twice and drives the two first-run paths end
 * to end. The create path proves the checkbox gate, the confirm words
 * gate, the wallet initialization from the shown phrase, the backup flag
 * write, the registration round, and the vote amount write. The import
 * path proves the paste validation (the count message while short, the
 * disabled action until the phrase restores), that import skips the
 * confirm step, and that Not now finishes the flow with the wallet
 * unregistered. Valid phrases are generated at run time; the artifact
 * carries no valid recovery phrase.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createApp, nextTick, h } from 'vue'
import Onboarding from '@/entrypoints/popup/onboarding/Onboarding.vue'
import { WalletBuilder } from '@/entrypoints/background/modules/wallet'
import type { UIWalletState } from '@/entrypoints/background/stores/wallet'

/** The mocked messaging calls, rewritten per test */
const walletSend = vi.hoisted(() => vi.fn())
const instanceSend = vi.hoisted(() => vi.fn())

/** The mocked stores' mutable side */
const testStore = vi.hoisted(() => ({
  setBackupConfirmed: vi.fn(async () => undefined),
  voteAmount: '100',
}))

vi.mock('@/entrypoints/background/messaging', () => ({
  walletMessaging: { sendMessage: walletSend },
  instanceMessaging: { sendMessage: instanceSend },
}))

vi.mock('@/entrypoints/background/stores/wallet', () => ({
  walletStore: {
    hasSeedPhrase: vi.fn(async () => false),
    setBackupConfirmed: testStore.setBackupConfirmed,
    balanceStorageItem: { watch: vi.fn(() => vi.fn()) },
  },
}))

vi.mock('@/entrypoints/background/stores/instance', () => ({
  instanceStore: {
    getInstanceId: vi.fn(async () => 'instance-id'),
    getRegisterStatus: vi.fn(async () => false),
  },
}))

vi.mock('@/entrypoints/background/stores/settings', () => ({
  settingsStore: {
    voteAmountStorageItem: {
      getValue: async () => ({
        name: 'voteAmount',
        type: 'input',
        value: testStore.voteAmount,
      }),
      setValue: async (next: { name: string; value: string }) => {
        testStore.voteAmount = next.value
      },
    },
  },
}))

/** The wallet state the background answers with after an initialization */
function walletStateFor(address: string): UIWalletState {
  return {
    address,
    scriptPayload: 'payload-20-bytes',
    scriptHex: '00',
    utxos: '[]',
    balance: { total: '0', spendable: '0' },
    tipHeight: 0,
    tipHash: '',
  }
}

/**
 * Mount the flow inside a host that records the flow's completion. The
 * host is what a popup shell is to the flow: the listener for complete.
 */
function mountOnboarding(): { root: HTMLElement; completed: () => number } {
  const root = document.createElement('div')
  document.body.appendChild(root)
  let completions = 0
  const app = createApp({
    render: () =>
      h(Onboarding, { onComplete: () => {
        completions += 1
      } }),
  })
  app.mount(root)
  return { root, completed: () => completions }
}

/** Set an input's value the way typing does */
function setInputValue(element: Element, value: string): void {
  ;(element as HTMLInputElement).value = value
  element.dispatchEvent(new Event('input'))
}

/** Click and let Vue settle, including the async handlers */
async function click(root: HTMLElement, testId: string): Promise<void> {
  const target = root.querySelector(`[data-testid="${testId}"]`) as HTMLElement | null
  if (!target) {
    throw new Error(`no element for ${testId}`)
  }
  target.click()
  await nextTick()
  await new Promise(resolve => setTimeout(resolve, 0))
  await nextTick()
}

/** The text the step caption shows */
function caption(root: HTMLElement): string {
  return (
    root.querySelector('[data-testid="onboarding-step-caption"]')
      ?.textContent ?? ''
  ).trim()
}

describe('the onboarding create path', () => {
  /** The signing WIF the mocked background answers with, built at run time */
  let signingWif: string

  beforeEach(() => {
    signingWif = WalletBuilder.buildWalletState(
      WalletBuilder.newMnemonic().toString(),
    ).signingKey
    vi.clearAllMocks()
    testStore.voteAmount = '100'
    walletSend.mockImplementation(async (method: string, data?: unknown) => {
      if (method === 'popup:initializeWallet') {
        return walletStateFor('lotus_16PSJQrF8xbn6NmvRVM9sD12HvsyuQjLQ')
      }
      if (method === 'popup:loadSigningKey') {
        return signingWif
      }
      throw new Error(`unexpected wallet message: ${method}`)
    })
    instanceSend.mockResolvedValue(undefined)
  })

  it('walks welcome to ready, writing the flag, the opt-in, and the amount', async () => {
    const { root, completed } = mountOnboarding()

    // welcome: the promise and the two paths
    expect(root.textContent).toContain('A reputation layer for X.')
    expect(root.textContent).toContain(
      'Your keys stay in this browser. Nothing leaves the extension.',
    )

    // create: the grid shows the generated phrase behind the checkbox gate
    await click(root, 'onboarding-create')
    expect(caption(root)).toBe('Step 2 of 6 · Create')
    const chips = [
      ...root.querySelectorAll('[data-testid="onboarding-seed-chip"]'),
    ]
    expect(chips).toHaveLength(12)
    const words = chips.map(chip =>
      (chip.textContent ?? '').trim().replace(/^\d+/, '').trim(),
    )
    const continueButton = root.querySelector(
      '[data-testid="onboarding-seed-continue"]',
    ) as HTMLButtonElement
    expect(continueButton.disabled).toBe(true)
    expect(root.textContent).toContain(
      'Anyone with these words can spend your Lotus.',
    )

    // the checkbox is the gate
    const checkbox = root.querySelector(
      '[data-testid="onboarding-wrote-down"]',
    ) as HTMLInputElement
    checkbox.click()
    await nextTick()
    expect(continueButton.disabled).toBe(false)
    await click(root, 'onboarding-seed-continue')

    // confirm: the labels name the positions asked for
    expect(caption(root)).toBe('Step 3 of 6 · Confirm')
    const labels = [...root.querySelectorAll('label > span')].map(
      span => (span.textContent ?? '').trim(),
    )
    const positions = labels
      .filter(label => label.startsWith('Word '))
      .map(label => Number(label.replace('Word ', '')))
    expect(positions).toHaveLength(3)

    // a wrong word shows the mismatch and keeps the gate shut
    const firstInput = root.querySelector(
      '[data-testid="onboarding-confirm-input-0"]',
    ) as HTMLInputElement
    setInputValue(firstInput, 'not-the-word')
    await nextTick()
    expect(root.textContent).toContain('Does not match.')
    const confirmButton = root.querySelector(
      '[data-testid="onboarding-confirm-continue"]',
    ) as HTMLButtonElement
    expect(confirmButton.disabled).toBe(true)

    // the right words open the gate and initialize the wallet
    positions.forEach((position, index) => {
      const input = root.querySelector(
        `[data-testid="onboarding-confirm-input-${index}"]`,
      ) as HTMLInputElement
      setInputValue(input, words[position - 1]!)
    })
    await nextTick()
    expect(confirmButton.disabled).toBe(false)
    await click(root, 'onboarding-confirm-continue')

    // the wallet initialized from the phrase the grid showed
    expect(walletSend).toHaveBeenCalledWith(
      'popup:initializeWallet',
      words.join(' '),
    )
    // the backup flag is written on confirmation
    expect(testStore.setBackupConfirmed).toHaveBeenCalledWith(true)

    // register: the confirmed terms, no cadence, and the gate note
    expect(caption(root)).toBe('Step 4 of 6 · Register')
    expect(root.textContent).toContain('News bulletin')
    expect(root.textContent).toContain('Engagement rewards')
    expect(root.textContent).toContain('Onboarding fund')
    expect(root.textContent).toContain(
      'Registration is not a gate. Voting works either way.',
    )
    expect(root.textContent).not.toMatch(/month/i)

    // the opt-in signs the instance id through the one registration path
    await click(root, 'onboarding-register-submit')
    expect(instanceSend).toHaveBeenCalledWith('popup:registerInstance', {
      optin: true,
      signature: expect.any(String),
    })

    // vote amount: the preset lands in the settings store
    expect(caption(root)).toBe('Step 5 of 6 · Vote amount')
    await click(root, 'onboarding-vote-preset-500')
    expect(
      (root.querySelector('[data-testid="onboarding-vote-figure"]')?.textContent ?? '').trim(),
    ).toBe('500')
    await click(root, 'onboarding-vote-continue')
    expect(testStore.voteAmount).toBe('500')

    // ready: the summary and the two ways out
    expect(caption(root)).toBe('Step 6 of 6 · Ready')
    expect(root.textContent).toContain('You are ready.')
    expect(
      root.querySelector('[data-testid="onboarding-ready-address"]')?.textContent,
    ).toContain('…')
    expect(
      root.querySelector('[data-testid="onboarding-ready-vote-amount"]')?.textContent,
    ).toContain('500 XPI')
    expect(
      root.querySelector('[data-testid="onboarding-ready-registration"]')?.textContent,
    ).toContain('Registered')

    await click(root, 'onboarding-ready-done')
    expect(completed()).toBe(1)
  })

  it('keeps the flow open with a quiet line when the wallet does not initialize', async () => {
    walletSend.mockImplementation(async (method: string) => {
      if (method === 'popup:loadSigningKey') {
        return signingWif
      }
      if (method === 'popup:initializeWallet') {
        // the background answered without a wallet state
        return undefined
      }
      throw new Error(`unexpected wallet message: ${method}`)
    })
    const { root } = mountOnboarding()
    await click(root, 'onboarding-create')

    // capture the shown words while the grid is on screen
    const words = [
      ...root.querySelectorAll('[data-testid="onboarding-seed-chip"]'),
    ].map(chip => (chip.textContent ?? '').trim().replace(/^\d+/, '').trim())
    const checkbox = root.querySelector(
      '[data-testid="onboarding-wrote-down"]',
    ) as HTMLInputElement
    checkbox.click()
    await nextTick()
    await click(root, 'onboarding-seed-continue')

    const labels = [...root.querySelectorAll('label > span')].map(
      span => (span.textContent ?? '').trim(),
    )
    const positions = labels
      .filter(label => label.startsWith('Word '))
      .map(label => Number(label.replace('Word ', '')))
    positions.forEach((position, index) => {
      const input = root.querySelector(
        `[data-testid="onboarding-confirm-input-${index}"]`,
      ) as HTMLInputElement
      setInputValue(input, words[position - 1]!)
    })
    await nextTick()
    await click(root, 'onboarding-confirm-continue')

    // the flow stays on confirm with the quiet line; the flag is untouched
    expect(caption(root)).toBe('Step 3 of 6 · Confirm')
    expect(
      root.querySelector('[data-testid="onboarding-init-error"]')?.textContent,
    ).toContain('The wallet did not initialize; try again.')
    expect(testStore.setBackupConfirmed).not.toHaveBeenCalled()
  })
})

describe('the onboarding import path', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    testStore.voteAmount = '100'
    walletSend.mockImplementation(async (method: string, data?: unknown) => {
      if (method === 'popup:initializeWallet') {
        return walletStateFor('lotus_1ImportedWallet00000000000000000000')
      }
      if (method === 'popup:loadSigningKey') {
        return WalletBuilder.buildWalletState(
          WalletBuilder.newMnemonic().toString(),
        ).signingKey
      }
      throw new Error(`unexpected wallet message: ${method}`)
    })
    instanceSend.mockResolvedValue(undefined)
  })

  it('validates the paste, skips confirm, and finishes unregistered on Not now', async () => {
    const { root, completed } = mountOnboarding()
    await click(root, 'onboarding-import')
    expect(caption(root)).toBe('Step 2 of 6 · Import')

    // a short paste names the count and keeps the action shut
    const textarea = root.querySelector(
      '[data-testid="onboarding-import-phrase"]',
    ) as HTMLTextAreaElement
    setInputValue(
      textarea,
      'lotus quill vault ember orbit steward cinder harbor tessera meridian almanac',
    )
    await nextTick()
    expect(
      root.querySelector('[data-testid="onboarding-import-error"]')?.textContent,
    ).toContain('That phrase has 11 words. A recovery phrase has 12.')
    const importButton = root.querySelector(
      '[data-testid="onboarding-import-submit"]',
    ) as HTMLButtonElement
    expect(importButton.disabled).toBe(true)

    // a phrase the wallet module cannot restore is rejected without storing
    setInputValue(
      textarea,
      'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu',
    )
    await nextTick()
    expect(
      root.querySelector('[data-testid="onboarding-import-error"]')?.textContent,
    ).toContain('That phrase is not a valid recovery phrase.')
    expect(importButton.disabled).toBe(true)

    // the ready phrase opens the action and initializes straight away
    const phrase = WalletBuilder.newMnemonic().toString()
    setInputValue(textarea, phrase)
    await nextTick()
    expect(importButton.disabled).toBe(false)
    await click(root, 'onboarding-import-submit')

    expect(walletSend).toHaveBeenCalledWith(
      'popup:initializeWallet',
      phrase,
    )
    expect(testStore.setBackupConfirmed).toHaveBeenCalledWith(true)

    // import skips the confirm step: the paste was the proof
    expect(caption(root)).toBe('Step 4 of 6 · Register')
    expect(root.textContent).not.toContain('Confirm words')

    // Not now is a peer: it finishes the flow without the opt-in
    await click(root, 'onboarding-register-skip')
    expect(instanceSend).not.toHaveBeenCalled()

    // the stored default amount carries through untouched
    await click(root, 'onboarding-vote-continue')
    expect(testStore.voteAmount).toBe('100')
    expect(
      root.querySelector('[data-testid="onboarding-ready-registration"]')?.textContent,
    ).toContain('Not registered')
    expect(completed()).toBe(0)

    await click(root, 'onboarding-ready-done')
    expect(completed()).toBe(1)
  })
})
