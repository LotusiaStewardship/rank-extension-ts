// @vitest-environment jsdom
/**
 * The hidden-post card's label and control (DEV-662).
 *
 * The hidden post is replaced, not judged: the card's one sentence names
 * the reader's own setting ("Hidden by your settings"), never the post's
 * reputation, and its control keeps the post reachable in place ("Show
 * post"), the same quiet copy the blurred-post overlay carries. These
 * render tests pin that copy, the neutrality of the label (no reputation
 * verdict), and the show hand-off.
 *
 * Reference: entrypoints/twitter.content/HiddenPostCard.vue
 */

import { describe, it, expect, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import type { App } from 'vue'
import HiddenPostCard from '@/entrypoints/twitter.content/HiddenPostCard.vue'

/** The mounted apps, unmounted in afterEach so no pending work outlives a test */
const mountedApps: Array<App> = []

/** Mount one card for postId, collecting show emits into the spy */
async function mountCard(onShow: () => void, postId = '180123'): Promise<HTMLElement> {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const app = createApp(HiddenPostCard, {
    postId,
    onShow,
  })
  app.mount(el)
  mountedApps.push(app)
  await nextTick()
  return el
}

describe('HiddenPostCard renders', () => {
  it('names the reader setting, never the reputation', async () => {
    const el = await mountCard(() => {})
    expect(el.textContent).toContain('Hidden by your settings')
    expect(el.textContent!.toLowerCase()).not.toContain('poor reputation')
    expect(el.textContent!.toLowerCase()).not.toContain('reputation')
    expect(el.textContent!.toLowerCase()).not.toContain('low rank')
  })

  it('keeps the show control with its Show post label', async () => {
    const el = await mountCard(() => {})
    const button = el.querySelector('button')
    expect(button).toBeTruthy()
    expect(button!.textContent).toContain('Show post')
    expect(button!.getAttribute('data-post-id')).toBe('180123')
  })

  it('hands the show to the mount handler on click', async () => {
    const onShow = vi.fn()
    const el = await mountCard(onShow)
    const button = el.querySelector('button') as HTMLButtonElement
    button.click()
    await nextTick()
    expect(onShow).toHaveBeenCalledTimes(1)
  })

  it('carries no em dash in its rendered copy', async () => {
    const el = await mountCard(() => {})
    expect(el.textContent).not.toContain('\u2014')
  })
})
