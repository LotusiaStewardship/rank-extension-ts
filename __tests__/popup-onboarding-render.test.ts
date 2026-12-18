// @vitest-environment jsdom
/**
 * Render: the onboarding flow (DEV-634).
 *
 * The walk mounts the flow twice and drives the two first-run paths end
 * to end. The create path proves the checkbox gate, the confirm words
 * gate, the wallet initialization from the shown phrase, the backup flag
 * write, the registration round, and the vote amount write. The import
 * path proves the twelve word fields (DEV-647): a wrong word marks its
 * field and stays, a correct word hands focus to the next field, the
 * assembled phrase initializes the wallet, and import skips the confirm
 * step. The quiet paste path proves a v1 import is not lost: the count
 * message while short, the rejected run, and a 24 word phrase that
 * restores. Not now finishes the flow with the wallet unregistered.
 * Valid phrases are generated at run time; the artifact carries no valid
 * recovery phrase.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createApp, nextTick, h } from 'vue'
import { Mnemonic } from 'xpi-ts/lib/bitcore'
import Onboarding from '@/entrypoints/popup/onboarding/Onboarding.vue'
import { WalletBuilder } from '@/entrypoints/background/modules/wallet'
import type { UIWalletState } from '@/entrypoints/background/stores/wallet'

/** The mocked messaging calls, rewritten per test */
const walletSend = vi.hoisted(() => vi.fn())
const instanceSend = vi.hoisted(() => vi.fn())

/** The mocked stores' mutable side */
const testStore = vi.hoisted(() => ({
  setBackupConfirmed: vi.fn(async () => undefined),
  setMigrationCompleted: vi.fn(async () => undefined),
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

vi.mock('@/entrypoints/background/stores/migration', () => ({
  migrationStore: {
    setCompleted: testStore.setMigrationCompleted,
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
function mountOnboarding(
  props: Record<string, unknown> = {},
): { root: HTMLElement; completed: () => number } {
  const root = document.createElement('div')
  document.body.appendChild(root)
  let completions = 0
  const app = createApp({
    render: () =>
      h(Onboarding, {
        ...props,
        onComplete: () => {
          completions += 1
        },
      }),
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

/** The import word field at a position */
function wordField(
  root: HTMLElement,
  index: number,
): HTMLInputElement {
  const field = root.querySelector(
    `[data-testid="onboarding-import-word-${index}"]`,
  ) as HTMLInputElement | null
  if (!field) {
    throw new Error(`no word field for ${index}`)
  }
  return field
}

/** The focused element's test id, or an empty string when nothing is */
function focusedTestId(): string {
  return (
    (document.activeElement as HTMLElement | null)?.getAttribute(
      'data-testid',
    ) ?? ''
  )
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
    // fresh onboarding completion writes the migration marker too
    expect(testStore.setMigrationCompleted).toHaveBeenCalledWith(true)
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

  it('renders the twelve word fields and walks one to the submit', async () => {
    const { root, completed } = mountOnboarding()
    await click(root, 'onboarding-import')
    expect(caption(root)).toBe('Step 2 of 6 · Import')

    // the grid: twelve fields, each quietly named Word 1 through Word 12
    const fields = [
      ...root.querySelectorAll('input[data-testid^="onboarding-import-word-"]'),
    ]
    expect(fields).toHaveLength(12)
    for (let index = 0; index < 12; index += 1) {
      expect(wordField(root, index).getAttribute('aria-label')).toBe(
        `Word ${index + 1}`,
      )
    }

    // a wrong word marks its field and does not advance
    const importButton = root.querySelector(
      '[data-testid="onboarding-import-submit"]',
    ) as HTMLButtonElement
    expect(importButton.disabled).toBe(true)
    const first = wordField(root, 0)
    setInputValue(first, 'qqqqq')
    await nextTick()
    expect(first.getAttribute('aria-invalid')).toBe('true')
    expect(first.className).toContain('border-danger')
    expect(focusedTestId()).toBe('onboarding-import-word-0')
    expect(importButton.disabled).toBe(true)

    // the right word clears the mark and hands focus to the next field
    // generated at run time; the artifact carries no valid phrase
    const words = WalletBuilder.newMnemonic().toString().split(/\s+/)
    setInputValue(first, words[0]!)
    await nextTick()
    expect(first.getAttribute('aria-invalid')).toBeNull()
    expect(focusedTestId()).toBe('onboarding-import-word-1')

    // the rest of the fields walk the same way; the last one stays put
    for (let index = 1; index < 12; index += 1) {
      setInputValue(wordField(root, index), words[index]!)
      await nextTick()
    }
    expect(focusedTestId()).toBe('onboarding-import-word-11')
    expect(
      root.querySelector('[data-testid="onboarding-import-word-count"]')
        ?.textContent,
    ).toContain('12 of 12 words.')
    expect(importButton.disabled).toBe(false)

    // the assembled phrase initializes the wallet and writes the flag
    await click(root, 'onboarding-import-submit')
    expect(walletSend).toHaveBeenCalledWith(
      'popup:initializeWallet',
      words.join(' '),
    )
    expect(testStore.setBackupConfirmed).toHaveBeenCalledWith(true)

    // import skips the confirm step: the fields were the proof
    expect(caption(root)).toBe('Step 4 of 6 · Register')
    expect(root.textContent).not.toContain('Confirm words')

    // Not now is a peer: it finishes the flow without the opt-in
    await click(root, 'onboarding-register-skip')
    expect(instanceSend).not.toHaveBeenCalled()

    // the stored default amount carries through untouched
    await click(root, 'onboarding-vote-continue')
    expect(testStore.voteAmount).toBe('100')
    await click(root, 'onboarding-ready-done')
    expect(completed()).toBe(1)
    expect(testStore.setMigrationCompleted).toHaveBeenCalledWith(true)
  })

  it('opens directly on the import step for the migration failure path', async () => {
    const { root } = mountOnboarding({ initialStep: 'import' })
    expect(caption(root)).toBe('Step 2 of 6 · Import')
    expect(
      root.querySelector('[data-testid="onboarding-import-word-0"]'),
    ).toBeTruthy()
    expect(testStore.setMigrationCompleted).not.toHaveBeenCalled()
  })

  it('keeps the paste path for a 24 word v1 phrase', async () => {
    const { root } = mountOnboarding()
    await click(root, 'onboarding-import')

    // the quiet switch hands the step to the paste field
    await click(root, 'onboarding-import-switch-paste')
    const textarea = root.querySelector(
      '[data-testid="onboarding-import-phrase"]',
    ) as HTMLTextAreaElement
    expect(textarea).toBeTruthy()
    const importButton = root.querySelector(
      '[data-testid="onboarding-import-submit"]',
    ) as HTMLButtonElement
    expect(importButton.disabled).toBe(true)

    // a short paste names the count and keeps the action shut
    setInputValue(
      textarea,
      'lotus quill vault ember orbit steward cinder harbor tessera meridian almanac',
    )
    await nextTick()
    expect(
      root.querySelector('[data-testid="onboarding-import-error"]')?.textContent,
    ).toContain('That phrase has 11 words. A recovery phrase has 12.')
    expect(importButton.disabled).toBe(true)

    // a run the wallet module cannot restore is rejected without storing
    setInputValue(
      textarea,
      'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu',
    )
    await nextTick()
    expect(
      root.querySelector('[data-testid="onboarding-import-error"]')?.textContent,
    ).toContain('That phrase is not a valid recovery phrase.')
    expect(importButton.disabled).toBe(true)

    // a 24 word phrase restores: the counts the grid cannot hold
    // generated at run time; the artifact carries no valid phrase
    const long = new Mnemonic(256).toString()
    expect(long.split(/\s+/)).toHaveLength(24)
    setInputValue(textarea, long)
    await nextTick()
    expect(importButton.disabled).toBe(false)
    await click(root, 'onboarding-import-submit')
    expect(walletSend).toHaveBeenCalledWith('popup:initializeWallet', long)
    expect(testStore.setBackupConfirmed).toHaveBeenCalledWith(true)
    expect(caption(root)).toBe('Step 4 of 6 · Register')
  })

  it('waits for a full grid before it names the phrase problem', async () => {
    const { root } = mountOnboarding()
    await click(root, 'onboarding-import')

    // a half-typed grid stays quiet: the counter carries the progress
    const words = WalletBuilder.newMnemonic().toString().split(/\s+/)
    for (let index = 0; index < 6; index += 1) {
      setInputValue(wordField(root, index), words[index]!)
      await nextTick()
    }
    expect(
      root.querySelector('[data-testid="onboarding-import-word-count"]')
        ?.textContent,
    ).toContain('6 of 12 words.')
    expect(
      root.querySelector('[data-testid="onboarding-import-error"]'),
    ).toBeNull()

    // a full grid the wallet module cannot restore names the reason
    const wrongTail = [...words.slice(0, 11), 'qqqqq']
    for (let index = 0; index < 12; index += 1) {
      setInputValue(wordField(root, index), wrongTail[index]!)
      await nextTick()
    }
    expect(
      root.querySelector('[data-testid="onboarding-import-error"]')?.textContent,
    ).toContain('That phrase is not a valid recovery phrase.')

    // the quiet switch round-trips back to the fields, words kept
    await click(root, 'onboarding-import-switch-paste')
    expect(
      root.querySelector('[data-testid="onboarding-import-phrase"]'),
    ).toBeTruthy()
    await click(root, 'onboarding-import-switch-words')
    expect(
      root.querySelector('[data-testid="onboarding-import-word-0"]'),
    ).toBeTruthy()
    expect(
      (wordField(root, 0) as HTMLInputElement).value,
    ).toBe(wrongTail[0] ?? '')
  })
})

describe('the pinned footer (DEV-652)', () => {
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

  /** The footer element the shell pins under the scroll */
  function footer(root: HTMLElement): HTMLElement {
    return root.querySelector(
      '[data-testid="onboarding-footer"]',
    ) as HTMLElement
  }

  /** The scrollable body the actions must stay out of */
  function body(root: HTMLElement): HTMLElement {
    return root.querySelector('main') as HTMLElement
  }

  /** The footer's buttons, in DOM order */
  function footerButtons(root: HTMLElement): HTMLButtonElement[] {
    return [...footer(root).querySelectorAll('button')]
  }

  it('walks every step with its actions pinned outside the scroll', async () => {
    const { root, completed } = mountOnboarding()

    // the shell grid pins the three rows: header, scroll, footer
    const shell = root.querySelector('div[class*="grid-rows-"]') as HTMLElement
    expect(shell?.className).toContain('grid-rows-[auto_minmax(0,1fr)_auto]')
    expect(body(root)).toBeTruthy()

    // welcome: the price line is footer content, the footer holds no
    // action, and the two path choices stay content buttons in the scroll
    expect(
      footer(root).querySelector('[data-testid="onboarding-welcome-price"]')
        ?.textContent,
    ).toContain('100 XPI per vote')
    expect(footer(root).querySelector('button')).toBeNull()
    expect(body(root).querySelectorAll('button')).toHaveLength(2)

    // seed: Back is secondary at 13px, Continue primary at 16px, both
    // in the footer and outside the scroll
    await click(root, 'onboarding-create')
    expect(caption(root)).toBe('Step 2 of 6 · Create')
    const seedButtons = footerButtons(root)
    expect(seedButtons).toHaveLength(2)
    expect(seedButtons[0]!.textContent?.trim()).toBe('Back')
    expect(seedButtons[0]!.className).toContain('text-[13px]')
    expect(seedButtons[0]!.className).not.toContain('text-[16px]')
    const seedContinue = seedButtons[1] as HTMLButtonElement
    expect(seedContinue.dataset.testid).toBe('onboarding-seed-continue')
    expect(seedContinue.className).toContain('text-[16px]')
    expect(body(root).contains(seedContinue)).toBe(false)
    // the checkbox gate still drives the pinned Continue
    expect(seedContinue.disabled).toBe(true)
    ;(
      root.querySelector('[data-testid="onboarding-wrote-down"]') as HTMLInputElement
    ).click()
    await nextTick()
    expect(seedContinue.disabled).toBe(false)

    // confirm: one primary action, gated until the words match
    const words = [
      ...root.querySelectorAll('[data-testid="onboarding-seed-chip"]'),
    ].map(chip => (chip.textContent ?? '').trim().replace(/^\d+/, '').trim())
    await click(root, 'onboarding-seed-continue')
    expect(caption(root)).toBe('Step 3 of 6 · Confirm')
    const confirmButtons = footerButtons(root)
    expect(confirmButtons).toHaveLength(1)
    expect(confirmButtons[0]!.dataset.testid).toBe('onboarding-confirm-continue')
    expect(confirmButtons[0]!.className).toContain('text-[16px]')
    expect(confirmButtons[0]!.className).not.toContain('text-[13px]')
    expect(body(root).contains(confirmButtons[0]!)).toBe(false)
    expect((confirmButtons[0] as HTMLButtonElement).disabled).toBe(true)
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
    expect((confirmButtons[0] as HTMLButtonElement).disabled).toBe(false)

    // register: Not now secondary at 13px beside the primary opt-in
    await click(root, 'onboarding-confirm-continue')
    expect(caption(root)).toBe('Step 4 of 6 · Register')
    const registerButtons = footerButtons(root)
    expect(registerButtons).toHaveLength(2)
    expect(registerButtons[0]!.dataset.testid).toBe('onboarding-register-skip')
    expect(registerButtons[0]!.className).toContain('text-[13px]')
    expect(registerButtons[1]!.dataset.testid).toBe('onboarding-register-submit')
    expect(registerButtons[1]!.className).toContain('text-[16px]')
    expect(body(root).contains(registerButtons[1]!)).toBe(false)

    // vote amount: the figure keeps the display treatment, the actions
    // stay pinned, and the gate follows the stored amount's validity
    await click(root, 'onboarding-register-submit')
    expect(caption(root)).toBe('Step 5 of 6 · Vote amount')
    const figure = root.querySelector(
      '[data-testid="onboarding-vote-figure"]',
    ) as HTMLElement
    expect(figure.className).toContain('leading-[1.05]')
    expect(figure.className).toContain('tracking-[-0.03em]')
    const voteButtons = footerButtons(root)
    expect(voteButtons).toHaveLength(2)
    expect(voteButtons[0]!.textContent?.trim()).toBe('Back')
    expect(voteButtons[0]!.className).toContain('text-[13px]')
    expect(voteButtons[1]!.dataset.testid).toBe('onboarding-vote-continue')
    expect(voteButtons[1]!.className).toContain('text-[16px]')
    expect(body(root).contains(voteButtons[1]!)).toBe(false)

    // ready: Done secondary at 13px beside the primary way out
    await click(root, 'onboarding-vote-continue')
    expect(caption(root)).toBe('Step 6 of 6 · Ready')
    const readyButtons = footerButtons(root)
    expect(readyButtons).toHaveLength(2)
    expect(readyButtons[0]!.dataset.testid).toBe('onboarding-ready-done')
    expect(readyButtons[0]!.className).toContain('text-[13px]')
    expect(readyButtons[1]!.dataset.testid).toBe('onboarding-ready-workspace')
    expect(readyButtons[1]!.className).toContain('text-[16px]')
    expect(body(root).contains(readyButtons[0]!)).toBe(false)

    // the pinned Done still finishes the flow
    await click(root, 'onboarding-ready-done')
    expect(completed()).toBe(1)
  })
})
