// @vitest-environment jsdom
/**
 * Render: the popup's Receive and Give subpages (DEV-643, mockup frames
 * 32-39). The chrome gate proves the shared shell draws the quiet back
 * link and the page title on both screens. The Receive gate proves the
 * copy row copies the full address, the QR block carries its accessible
 * label, and the two confirmations ("Address copied" and "Request
 * copied") are polite lines under the action that caused them. The Give
 * gate proves the six states: the disabled action says in text what is
 * missing, an invalid field carries its reason and the danger border,
 * the amount truncates to six decimals in place, sending locks the
 * fields, success replaces the form with the receipt and the Explorer
 * link, a rejection rules its headline with the friendly line and the
 * raw reason under Details, and an empty wallet offers Receive.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, nextTick, h } from 'vue'
import type { App } from 'vue'
import ReceivePage from '@/components/pages/popup/ReceivePage.vue'
import GivePage from '@/components/pages/popup/GivePage.vue'
import { DEFAULT_EXPLORER_URL } from '@/utils/constants'

/** The characterization address from the BIP44 vectors */
const ADDRESS = 'lotus_16PSJQrF8xbn6NmvRVM9sD12HvsyuQjLQNkQN6UG1'
/** The shortened display form the glance and the subpages share */
const SHORT_ADDRESS = 'lotus_16PSJQ…6UG1'
/** A funded wallet's spendable satoshis: 12,480 XPI */
const SPENDABLE = '12480000000'
/** A recipient the mocked validator accepts */
const RECIPIENT = 'lotus_1RecipientWallet00000000000000000000'
/** A txid the background answers with */
const TXID = 'ab'.repeat(32)
/** The raw reason the mocked network rejects with (frame 38's vector) */
const RAW_REASON =
  'Broadcast failed: Transaction rejected by mempool: min relay fee not met'
/** The friendly line the DEV-646 mapping returns for that reason */
const FRIENDLY_REASON =
  'The fee is below the network minimum. Nothing was spent.'

/** The mocked messaging call the Give send rides */
const walletSend = vi.hoisted(() => vi.fn())

vi.mock('@/entrypoints/background/messaging', () => ({
  walletMessaging: { sendMessage: walletSend },
}))

vi.mock('@/entrypoints/background/modules/wallet', () => ({
  WalletTools: {
    // an address is valid when it carries the chain's `lotus_` prefix
    isValidAddress: vi.fn((candidate: string) => candidate.startsWith('lotus_')),
    signMessage: vi.fn(() => 'signature'),
  },
}))

vi.mock('qrcode-vue3', () => ({
  default: {
    name: 'QRCodeStub',
    // the real component is async; the stub resolves inside Suspense at once
    setup: () => () => h('div', { 'data-testid': 'receive-qr-stub' }),
  },
}))

/** The clipboard write the copy actions go through */
const writeText = vi.fn(async () => undefined)

/** The mounted apps, unmounted in afterEach so no timer outlives a test */
const mountedApps: Array<App> = []

/** Mount one component into the document, return its root element */
function mount(
  component: unknown,
  props: Record<string, unknown> = {},
): HTMLElement {
  const root = document.createElement('div')
  document.body.appendChild(root)
  // the panel render tests mount the same way, through `as never`
  const app = createApp({ render: () => h(component as never, props as never) })
  app.mount(root)
  mountedApps.push(app)
  return root
}

/** Set an input's value the way typing does */
function setInputValue(element: Element, value: string): void {
  ;(element as HTMLInputElement).value = value
  element.dispatchEvent(new Event('input'))
}

/** Click and let Vue settle, including the async handlers */
async function click(root: HTMLElement, testId: string): Promise<void> {
  const target = root.querySelector(
    `[data-testid="${testId}"]`,
  ) as HTMLElement | null
  if (!target) {
    throw new Error(`no element for ${testId}`)
  }
  target.click()
  await nextTick()
  await new Promise(resolve => setTimeout(resolve, 0))
  await nextTick()
}

/** Type into a field and let the truncating effect settle */
async function type(
  root: HTMLElement,
  testId: string,
  value: string,
): Promise<void> {
  const input = root.querySelector(
    `input[data-testid="${testId}"]`,
  ) as HTMLInputElement | null
  if (!input) {
    throw new Error(`no input for ${testId}`)
  }
  setInputValue(input, value)
  await nextTick()
  await nextTick()
}

/** The input the test id names, typed to as an HTMLInputElement */
function field(root: HTMLElement, testId: string): HTMLInputElement {
  const input = root.querySelector(
    `input[data-testid="${testId}"]`,
  ) as HTMLInputElement | null
  if (!input) {
    throw new Error(`no input for ${testId}`)
  }
  return input
}

beforeEach(() => {
  writeText.mockClear()
  walletSend.mockReset()
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  })
})

afterEach(() => {
  while (mountedApps.length > 0) {
    mountedApps.pop()?.unmount()
  }
  document.body.innerHTML = ''
})

describe("the subpages' shared chrome (frames 32-39)", () => {
  it('draws the quiet back link and the title on Receive', async () => {
    const root = mount(ReceivePage, { address: ADDRESS })
    expect(root.querySelector('h1')?.textContent).toBe('Receive')
    const backLink = root.querySelector('[data-testid="back-to-glance"]')
    expect(backLink?.textContent).toContain('Back to the glance')
    expect(backLink?.getAttribute('href')).toBe('#glance')
  })

  it('draws the quiet back link and the title on Give', async () => {
    const root = mount(GivePage, {
      address: ADDRESS,
      spendableBalance: SPENDABLE,
    })
    expect(root.querySelector('h1')?.textContent).toBe('Give')
    expect(
      root.querySelector('[data-testid="back-to-glance"]')?.textContent,
    ).toContain('Back to the glance')
  })

  it('returns to the glance through the back link', async () => {
    const backs: number[] = []
    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      render: () =>
        h(ReceivePage, { address: ADDRESS, onBack: () => backs.push(1) }),
    })
    app.mount(root)
    mountedApps.push(app)
    await click(root, 'back-to-glance')
    expect(backs).toHaveLength(1)
  })
})

describe('the Receive page (frames 32-33)', () => {
  it('copies the full address from the shortened row', async () => {
    const root = mount(ReceivePage, { address: ADDRESS })
    // the copy row displays the shortened form
    expect(root.textContent).toContain(SHORT_ADDRESS)
    expect(root.textContent).not.toContain(ADDRESS)
    // the QR block carries its accessible label
    const qr = root.querySelector('[data-testid="receive-qr-stub"]')
    expect(qr?.getAttribute('aria-label')).toBe(`QR code for ${SHORT_ADDRESS}`)
    expect(qr?.getAttribute('role')).toBe('img')
    // no confirmation is standing before a copy
    expect(root.querySelector('[data-testid="receive-address-copied"]')).toBeNull()

    // the icon button copies the full address
    const copyButton = root.querySelector(
      'button[aria-label="Copy wallet address"]',
    ) as HTMLButtonElement
    copyButton.click()
    await nextTick()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(writeText).toHaveBeenCalledWith(ADDRESS)
    // the confirmation is a polite, visible line under the row
    const confirmation = root.querySelector(
      '[data-testid="receive-address-copied"]',
    )
    expect(confirmation?.textContent).toContain('Address copied')
    expect(confirmation?.getAttribute('role')).toBe('status')
    expect(confirmation?.getAttribute('aria-live')).toBe('polite')
  })

  it('copies the request sentence only when an amount stands', async () => {
    const root = mount(ReceivePage, { address: ADDRESS })

    // no amount: Copy request copies the bare address
    await click(root, 'receive-copy-request')
    expect(writeText).toHaveBeenLastCalledWith(ADDRESS)
    expect(
      root.querySelector('[data-testid="receive-request-copied"]')?.textContent,
    ).toContain('Request copied')

    // a filled amount turns the copy into the ask
    await type(root, 'receive-request-amount', '500')
    await click(root, 'receive-copy-request')
    expect(writeText).toHaveBeenLastCalledWith(`Send 500 XPI to ${ADDRESS}`)
    const confirmation = root.querySelector(
      '[data-testid="receive-request-copied"]',
    )
    expect(confirmation?.textContent).toContain('Request copied')
    expect(confirmation?.getAttribute('role')).toBe('status')
    expect(confirmation?.getAttribute('aria-live')).toBe('polite')

    // an unusable amount is not asked for
    await type(root, 'receive-request-amount', 'not-a-number')
    await click(root, 'receive-copy-request')
    expect(writeText).toHaveBeenLastCalledWith(ADDRESS)
  })
})

describe('the Give page (frames 34-39)', () => {
  it('keeps the action honest while the fields are empty', () => {
    const root = mount(GivePage, {
      address: ADDRESS,
      spendableBalance: SPENDABLE,
    })
    const submit = root.querySelector(
      '[data-testid="give-submit"]',
    ) as HTMLButtonElement
    expect(submit.disabled).toBe(true)
    // the disabled action says in text what is missing
    expect(root.querySelector('[data-testid="give-gate-line"]')?.textContent).toBe(
      'Give unlocks with a valid recipient address and an amount within your spendable balance.',
    )
    // no field carries a validation state before the user types
    expect(field(root, 'give-address').getAttribute('aria-invalid')).toBeNull()
    expect(field(root, 'give-amount').getAttribute('aria-invalid')).toBeNull()
  })

  it('marks a valid form with the success border and the ready sentence', async () => {
    const root = mount(GivePage, {
      address: ADDRESS,
      spendableBalance: SPENDABLE,
    })
    await type(root, 'give-address', RECIPIENT)
    await type(root, 'give-amount', '250')

    // the address field carries the success border and the check mark
    expect(field(root, 'give-address').className).toContain('border-success')
    expect(root.querySelector('[data-testid="give-address"] ~ svg')).toBeTruthy()
    // the amount field carries the success border
    expect(field(root, 'give-amount').className).toContain('border-success')
    // the ready sentence stands under the action
    expect(
      root.querySelector('[data-testid="give-ready-status"]')?.textContent,
    ).toContain('Address and amount check out.')
    // the action is armed
    const submit = root.querySelector(
      '[data-testid="give-submit"]',
    ) as HTMLButtonElement
    expect(submit.disabled).toBe(false)
    expect(submit.textContent).toBe('Give')
    // no gate line stands next to an armed action
    expect(root.querySelector('[data-testid="give-gate-line"]')).toBeNull()
  })

  it('carries the reason under an invalid field, never color alone', async () => {
    const root = mount(GivePage, {
      address: ADDRESS,
      spendableBalance: SPENDABLE,
    })

    // an invalid address carries the danger border, the aria flag, and its reason
    await type(root, 'give-address', 'not-an-address')
    expect(field(root, 'give-address').className).toContain('border-danger')
    expect(field(root, 'give-address').getAttribute('aria-invalid')).toBe('true')
    expect(
      root.querySelector('[data-testid="give-address-error"]')?.textContent,
    ).toContain('That is not a valid Lotus address.')
    const submit = root.querySelector(
      '[data-testid="give-submit"]',
    ) as HTMLButtonElement
    expect(submit.disabled).toBe(true)
    // the amount is still empty, so the gate names both gaps
    expect(root.querySelector('[data-testid="give-gate-line"]')?.textContent).toBe(
      'Give unlocks with a valid recipient address and an amount within your spendable balance.',
    )

    // a corrected address clears the reason and the flag
    await type(root, 'give-address', RECIPIENT)
    expect(root.querySelector('[data-testid="give-address-error"]')).toBeNull()
    expect(field(root, 'give-address').getAttribute('aria-invalid')).toBeNull()

    // an out-of-range amount carries its own reason
    await type(root, 'give-amount', '999999')
    expect(field(root, 'give-amount').className).toContain('border-danger')
    expect(field(root, 'give-amount').getAttribute('aria-invalid')).toBe('true')
    expect(
      root.querySelector('[data-testid="give-amount-error"]')?.textContent,
    ).toContain('Enter an amount above zero and within your spendable balance.')
    expect(
      root.querySelector('[data-testid="give-gate-line"]')?.textContent,
    ).toContain('an amount within your spendable balance')

    // zero is not an amount either
    await type(root, 'give-amount', '0')
    expect(field(root, 'give-amount').className).toContain('border-danger')
    expect(
      (root.querySelector('[data-testid="give-submit"]') as HTMLButtonElement)
        .disabled,
    ).toBe(true)
  })

  it('truncates the amount to six decimals, never rounds', async () => {
    const root = mount(GivePage, {
      address: ADDRESS,
      spendableBalance: SPENDABLE,
    })
    await type(root, 'give-amount', '1.1234567')
    // the seventh decimal is cut off in place
    expect(field(root, 'give-amount').value).toBe('1.123456')
    expect(field(root, 'give-amount').className).toContain('border-success')
    await type(root, 'give-amount', '2.0000000')
    expect(field(root, 'give-amount').value).toBe('2.000000')
  })

  it('locks the fields while the send is on its way', async () => {
    let releaseSend: ((answer: string) => void) | undefined
    walletSend.mockImplementation(
      (method: string) =>
        new Promise<string>(resolve => {
          if (method === 'popup:sendLotus') {
            releaseSend = resolve
          } else {
            resolve(undefined as unknown as string)
          }
        }),
    )
    const root = mount(GivePage, {
      address: ADDRESS,
      spendableBalance: SPENDABLE,
    })
    await type(root, 'give-address', RECIPIENT)
    await type(root, 'give-amount', '250')
    await click(root, 'give-submit')

    // frame 36: the card is busy, the fields locked, the action says Sending
    expect(
      root.querySelector('[data-testid="give-form-card"]')?.getAttribute('aria-busy'),
    ).toBe('true')
    expect(field(root, 'give-address').disabled).toBe(true)
    expect(field(root, 'give-amount').disabled).toBe(true)
    const submit = root.querySelector(
      '[data-testid="give-submit"]',
    ) as HTMLButtonElement
    expect(submit.textContent).toBe('Sending')
    expect(submit.disabled).toBe(true)
    expect(
      root.querySelector('[data-testid="give-sending-status"]')?.textContent,
    ).toContain('Sending to the network. Fields are locked.')
    // the send message carries the amount in satoshis
    expect(walletSend).toHaveBeenCalledWith('popup:sendLotus', {
      outAddress: RECIPIENT,
      outValue: 250_000_000,
    })

    releaseSend?.(TXID)
    await nextTick()
    await new Promise(resolve => setTimeout(resolve, 0))
    await nextTick()
    // the send lands as the receipt, not the form
    expect(
      root.querySelector('[data-testid="give-receipt-amount"]')?.textContent,
    ).toContain('250')
  })

  it('replaces the form with the receipt, the txid, and the Explorer link', async () => {
    walletSend.mockResolvedValue(TXID)
    const root = mount(GivePage, {
      address: ADDRESS,
      spendableBalance: SPENDABLE,
    })
    await type(root, 'give-address', RECIPIENT)
    await type(root, 'give-amount', '250')
    await click(root, 'give-submit')

    // frame 37: the receipt replaces the form
    expect(root.querySelector('[data-testid="give-form-card"] form')).toBeNull()
    expect(
      root.querySelector('[data-testid="give-receipt-amount"]')?.textContent,
    ).toContain('250')
    const rows = root.querySelector('[data-testid="give-receipt-rows"]')
    expect(rows?.textContent).toContain('From')
    expect(rows?.textContent).toContain(SHORT_ADDRESS)
    expect(rows?.textContent).toContain('To')
    expect(rows?.textContent).toContain('abababab…abababab')
    expect(rows?.textContent).toContain('Transaction')
    expect(rows?.textContent).toContain('Network')
    expect(rows?.textContent).toContain('Mainnet')
    // the Explorer link opens the txid
    const link = root.querySelector(
      '[data-testid="give-explorer-link"]',
    ) as HTMLAnchorElement
    expect(link.getAttribute('href')).toBe(`${DEFAULT_EXPLORER_URL}/tx/${TXID}`)
    expect(link.getAttribute('target')).toBe('_blank')
    // the polite success line states the acceptance
    const status = root.querySelector('[data-testid="give-success-status"]')
    expect(status?.textContent).toContain('The network accepted it.')
    expect(status?.getAttribute('aria-live')).toBe('polite')
  })

  it('rules the rejection headline and keeps the raw reason under Details', async () => {
    walletSend.mockResolvedValue(RAW_REASON)
    const root = mount(GivePage, {
      address: ADDRESS,
      spendableBalance: SPENDABLE,
    })
    await type(root, 'give-address', RECIPIENT)
    await type(root, 'give-amount', '250')
    await click(root, 'give-submit')

    // frame 38: the notice rules its headline as an alert
    const notice = root.querySelector('[data-testid="give-rejection-notice"]')
    expect(notice?.getAttribute('role')).toBe('alert')
    expect(notice?.textContent).toContain(
      'The network rejected this send. Nothing was sent.',
    )
    // the form stands for a retry, with its fields kept
    expect(root.querySelector('[data-testid="give-submit"]')).toBeTruthy()
    expect(field(root, 'give-address').value).toBe(RECIPIENT)
    // the Details disclosure carries the friendly line and the raw reason
    const details = root.querySelector('[data-testid="give-rejection-details"]')
    expect(details?.textContent).toContain(FRIENDLY_REASON)
    expect(details?.textContent).toContain(RAW_REASON)

    // Try again clears the notice and leaves the form filled
    await click(root, 'give-try-again')
    expect(root.querySelector('[data-testid="give-rejection-notice"]')).toBeNull()
    expect(field(root, 'give-address').value).toBe(RECIPIENT)
  })

  it('reduces a thrown failure through the friendly mapping', async () => {
    walletSend.mockRejectedValue(new TypeError('Failed to fetch'))
    const root = mount(GivePage, {
      address: ADDRESS,
      spendableBalance: SPENDABLE,
    })
    await type(root, 'give-address', RECIPIENT)
    await type(root, 'give-amount', '250')
    await click(root, 'give-submit')

    const details = root.querySelector('[data-testid="give-rejection-details"]')
    expect(details?.textContent).toContain(
      'The network connection failed. Nothing was spent.',
    )
    expect(details?.textContent).toContain('Failed to fetch')
  })

  it('offers Receive instead of the form on an empty wallet', async () => {
    const received: number[] = []
    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      render: () =>
        h(GivePage, {
          address: ADDRESS,
          spendableBalance: '0',
          onReceive: () => received.push(1),
        }),
    })
    app.mount(root)
    mountedApps.push(app)

    // frame 39: the empty state, the Receive offer, the quiet helper
    expect(root.querySelector('[data-testid="give-empty-card"]')).toBeTruthy()
    expect(root.querySelector('[data-testid="give-form-card"]')).toBeNull()
    expect(root.textContent).toContain('No Lotus to give.')
    expect(root.textContent).toContain(
      'Receive XPI to this wallet, then come back to send.',
    )
    expect(root.textContent).toContain('0 XPI')
    expect(root.textContent).toContain(
      'Give is unavailable until the wallet holds Lotus.',
    )
    await click(root, 'give-empty-receive')
    expect(received).toHaveLength(1)
  })
})
