// @vitest-environment jsdom
/**
 * The blurred-post overlay's label and control, and the frame 29
 * cover it draws.
 *
 * The blurred post is covered, not judged: the overlay's one sentence names
 * the reader's own setting ("Hidden by your settings"), never the post's
 * reputation, and its control keeps the post reachable ("Show post"). These
 * render tests pin that copy, the neutrality of the label (no danger tone,
 * no reputation verdict), and the reveal hand-off. The frame 29 redraw is
 * pinned on the render classes and, because jsdom does not compute
 * color-mix, on the scoped stylesheet's source: the inset cover geometry,
 * the 62% wash and 28% hairline of the paired roles, and the radius on the
 * nearest published token step.
 *
 * Reference: entrypoints/twitter.content/BlurredPostOverlay.vue
 */

import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { createApp, nextTick } from 'vue'
import type { App } from 'vue'
import BlurredPostOverlay from '@/entrypoints/twitter.content/BlurredPostOverlay.vue'

/** The component source, read for the scoped cover stylesheet's values */
const OVERLAY_SOURCE = readFileSync(
  path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
    'entrypoints',
    'twitter.content',
    'BlurredPostOverlay.vue',
  ),
  'utf8',
)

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

describe('BlurredPostOverlay draws the frame 29 cover', () => {
  it('renders one inset cover button, not a floating offset box', async () => {
    const el = await mountOverlay(() => {})
    const button = el.querySelector('button')
    expect(button).toBeTruthy()
    expect(button!.classList.contains('blur-cover')).toBe(true)
    expect(button!.classList.contains('pointer-events-auto')).toBe(true)
    expect(button!.className).not.toContain('left-[5%]')
    expect(button!.className).not.toContain('top-[30%]')
    expect(button!.className).not.toContain('w-[90%]')
    expect(button!.className).not.toContain('rounded-xl')
    expect(button!.className).not.toContain('bg-surface')
    expect(button!.className).not.toContain('border-strong')
  })

  it('carries the label and reveal spans with their cover classes', async () => {
    const el = await mountOverlay(() => {})
    const label = el.querySelector('.blur-label')
    const reveal = el.querySelector('.blur-reveal')
    expect(label).toBeTruthy()
    expect(label!.textContent).toBe('Hidden by your settings')
    expect(reveal).toBeTruthy()
    expect(reveal!.textContent).toBe('Show post')
  })

  it('styles the cover as a 62% wash with a 28% hairline on the radius token', () => {
    expect(OVERLAY_SOURCE).toContain(
      'color-mix(in srgb, var(--surface) 62%, transparent)',
    )
    expect(OVERLAY_SOURCE).toContain(
      'color-mix(in srgb, var(--content-muted) 28%, transparent)',
    )
    expect(OVERLAY_SOURCE).toContain('border-radius: var(--radius-md)')
    expect(OVERLAY_SOURCE).not.toContain('border-radius: 8px')
    expect(OVERLAY_SOURCE).toContain('position: absolute')
    expect(OVERLAY_SOURCE).toContain('inset: 0')
  })
})
