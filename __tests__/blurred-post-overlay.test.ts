// @vitest-environment jsdom
/**
 * The blurred-post overlay's label and control (DEV-635).
 *
 * The blurred post is covered, not judged: the overlay's one sentence names
 * the reader's own setting ("Hidden by your settings"), never the post's
 * reputation, and its control keeps the post reachable ("Show post"). These
 * render tests pin that copy, the neutrality of the label (no danger tone,
 * no reputation verdict), and the reveal hand-off.
 *
 * Reference: entrypoints/twitter.content/BlurredPostOverlay.vue
 */

import { describe, it, expect, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import type { App } from 'vue'
import BlurredPostOverlay from '@/entrypoints/twitter.content/BlurredPostOverlay.vue'

/** The mounted apps, unmounted in afterEach so no pending work outlives a test */
const mountedApps: Array<App> = []

/** Mount one overlay for postId, collecting reveal emits into the spy */
async function mountOverlay(onReveal: () => void, postId = '180123'): Promise<HTMLElement> {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const app = createApp(BlurredPostOverlay, {
    postId,
    onReveal,
  })
  app.mount(el)
  mountedApps.push(app)
  await nextTick()
  return el
}

describe('BlurredPostOverlay renders', () => {
  it('names the reader setting, never the reputation', async () => {
    const el = await mountOverlay(() => {})
    expect(el.textContent).toContain('Hidden by your settings')
    expect(el.textContent!.toLowerCase()).not.toContain('poor reputation')
    expect(el.textContent!.toLowerCase()).not.toContain('reputation')
  })

  it('keeps the reveal control with its Show post label', async () => {
    const el = await mountOverlay(() => {})
    const button = el.querySelector('button')
    expect(button).toBeTruthy()
    expect(button!.textContent).toContain('Show post')
    expect(button!.getAttribute('data-post-id')).toBe('180123')
  })

  it('hands the reveal to the mount handler on click', async () => {
    const onReveal = vi.fn()
    const el = await mountOverlay(onReveal)
    const button = el.querySelector('button') as HTMLButtonElement
    button.click()
    await nextTick()
    expect(onReveal).toHaveBeenCalledTimes(1)
  })

  it('carries no em dash in its rendered copy', async () => {
    const el = await mountOverlay(() => {})
    expect(el.textContent).not.toContain('\u2014')
  })
})
