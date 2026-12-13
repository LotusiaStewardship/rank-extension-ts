// @vitest-environment jsdom
/**
 * Render: the glance wallet card and the glance footer (DEV-632,
 * DEV-652, mockup frames 1 to 5). The balance figure carries the
 * mockup's display treatment, weight 500 with 1.05 leading and
 * -0.03em tracking, in the mono face. The copy affordance confirms
 * with the same visible polite status line the Wallet page uses, kept
 * beside the button's own label swap, and stands down after two
 * seconds. An empty wallet drops the card's buttons. The footer's
 * primary actions sit at 16px and its secondary action at 13px, the
 * mockup's button ladder.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, nextTick, h } from 'vue'
import type { App } from 'vue'
import GlanceWalletCard from '@/components/pages/popup/GlanceWalletCard.vue'
import GlanceFooter from '@/components/pages/popup/GlanceFooter.vue'

/** The characterization address from the BIP44 vectors */
const ADDRESS = 'lotus_16PSJQrF8xbn6NmvRVM9sD12HvsyuQjLQNkQN6UG1'
/** A funded wallet's total satoshis: 12,480 XPI */
const TOTAL = '12480000000'

/** The clipboard write the copy affordance goes through */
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
  const app = createApp({
    render: () => h(component as never, props as never),
  })
  app.mount(root)
  mountedApps.push(app)
  return root
}

/** Let the async copy handler and the renders settle */
async function settle(): Promise<void> {
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

beforeEach(() => {
  writeText.mockClear()
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  })
})

afterEach(() => {
  mountedApps.splice(0).forEach(app => app.unmount())
})

describe('the glance wallet card (frames 1-5)', () => {
  it('sets the balance figure at weight 500, 1.05 leading, -0.03em tracking', () => {
    const root = mount(GlanceWalletCard, {
      address: ADDRESS,
      totalBalance: TOTAL,
      empty: false,
    })
    const figure = root.querySelector('[data-numeric]') as HTMLElement
    expect(figure.textContent?.trim()).toBe('12,480')
    expect(figure.className).toContain('font-mono')
    expect(figure.className).toContain('font-medium')
    expect(figure.className).toContain('leading-[1.05]')
    expect(figure.className).toContain('tracking-[-0.03em]')
    expect(figure.className).toContain('tabular-nums')
  })

  it('confirms a copy with the visible polite line beside the label swap', async () => {
    vi.useFakeTimers()
    try {
      const root = mount(GlanceWalletCard, {
        address: ADDRESS,
        totalBalance: TOTAL,
        empty: false,
      })
      // no confirmation stands before a copy
      expect(
        root.querySelector('[data-testid="glance-address-copied"]'),
      ).toBeNull()

      const button = root.querySelector(
        'button[aria-label="Copy wallet address"]',
      ) as HTMLButtonElement
      button.click()
      await settle()

      // the full address was copied, and the confirmation is a visible
      // polite line under the address row, not an aria-only swap
      expect(writeText).toHaveBeenCalledWith(ADDRESS)
      const confirmation = root.querySelector(
        '[data-testid="glance-address-copied"]',
      )
      expect(confirmation?.textContent).toContain('Address copied.')
      expect(confirmation?.getAttribute('role')).toBe('status')
      expect(confirmation?.getAttribute('aria-live')).toBe('polite')
      // the button's own announcement still swaps
      expect(button.getAttribute('aria-label')).toBe('Address copied')

      // the line stands down after two seconds
      vi.advanceTimersByTime(2000)
      await nextTick()
      expect(
        root.querySelector('[data-testid="glance-address-copied"]'),
      ).toBeNull()
      expect(button.getAttribute('aria-label')).toBe('Copy wallet address')
    } finally {
      vi.useRealTimers()
    }
  })

  it('drops the Receive and Give buttons from an empty wallet', () => {
    const root = mount(GlanceWalletCard, {
      address: ADDRESS,
      totalBalance: '0',
      empty: true,
    })
    expect(root.textContent).toContain('0')
    expect(root.querySelectorAll('button')).toHaveLength(1)
    expect(
      root.querySelector('button[aria-label="Copy wallet address"]'),
    ).toBeTruthy()
  })
})

describe('the glance footer', () => {
  it('keeps the workspace action at the primary size', () => {
    const root = mount(GlanceFooter, { empty: false, price: '100' })
    const open = [...root.querySelectorAll('button')].find(button =>
      (button.textContent ?? '').includes('Open workspace'),
    ) as HTMLButtonElement
    expect(open).toBeTruthy()
    expect(open.className).toContain('text-[16px]')
    expect(root.textContent).toContain('100 XPI per vote')
  })

  it('sizes the empty wallet swap: Receive primary, Give secondary', () => {
    const root = mount(GlanceFooter, { empty: true, price: '100' })
    const buttons = [...root.querySelectorAll('button')]
    expect(buttons).toHaveLength(2)
    const receive = buttons[0] as HTMLButtonElement
    const give = buttons[1] as HTMLButtonElement
    expect(receive.textContent?.trim()).toBe('Receive')
    expect(receive.className).toContain('text-[16px]')
    expect(give.textContent?.trim()).toBe('Give')
    expect(give.className).toContain('text-[13px]')
  })
})
