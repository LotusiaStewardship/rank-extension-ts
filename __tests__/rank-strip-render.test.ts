// @vitest-environment jsdom
/**
 * The rank strip's rendered states (DEV-633, DEV-653).
 *
 * The strip's state model is pinned in strip-states.test.ts; these render
 * tests pin the copy the component itself draws, the part the mapping
 * cannot carry. The guest state is the DEV-653 swap: the blind sentence is
 * the visible cue and the wallet sentence moves to the screen-reader line
 * (frame 28), while the rest state keeps its single visible sentence.
 *
 * Reference: entrypoints/twitter.content/RankStrip.vue
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createApp, nextTick } from 'vue'
import type { App } from 'vue'
import RankStrip from '@/entrypoints/twitter.content/RankStrip.vue'
import type { StripState } from '@/entrypoints/twitter.content/strip'

/** The mounted apps, unmounted in afterEach so no pending work outlives a test */
const mountedApps: Array<App> = []
/** The mount points, removed in afterEach for the same reason */
const mountPoints: Array<HTMLElement> = []

/** Mount one strip for the given state with the standing props */
async function mountStrip(state: StripState): Promise<HTMLElement> {
  const el = document.createElement('div')
  document.body.appendChild(el)
  mountPoints.push(el)
  const app = createApp(RankStrip, {
    postId: '180123',
    profileId: 'wren.okada',
    state,
    voteAmountSats: '100000000',
    howHref: 'https://lotusia.org/how',
    openHref: 'chrome-extension://test/popup.html',
  })
  app.mount(el)
  mountedApps.push(app)
  await nextTick()
  return el
}

beforeEach(() => {
  mountedApps.length = 0
  mountPoints.length = 0
})

afterEach(() => {
  for (const app of mountedApps) {
    app.unmount()
  }
  for (const el of mountPoints) {
    el.remove()
  }
})

describe('RankStrip renders the guest state strings (DEV-653)', () => {
  it('says the blind sentence visibly and keeps the wallet line for screen readers', async () => {
    const el = await mountStrip({ kind: 'guest' })
    const row3 = el.querySelector('.strip-row3')
    expect(row3).toBeTruthy()
    const visible = row3!.querySelector('span:not(.sr-only)')
    expect(visible!.textContent).toBe('Sentiment hidden until you vote')
    const srOnly = row3!.querySelector('span.sr-only')
    expect(srOnly).toBeTruthy()
    expect(srOnly!.textContent).toBe('Only a wallet can reveal sentiment.')
  })

  it('carries the wallet sentence exactly once in the guest state', async () => {
    const el = await mountStrip({ kind: 'guest' })
    const matches = Array.from(el.querySelectorAll('span')).filter(
      span => span.textContent === 'Only a wallet can reveal sentiment.',
    )
    expect(matches).toHaveLength(1)
    expect(matches[0]!.classList.contains('sr-only')).toBe(true)
  })

  it('keeps the guest row one link to the extension', async () => {
    const el = await mountStrip({ kind: 'guest' })
    expect(el.textContent).toContain('Open the extension to see sentiment')
  })

  it('names the blind meter as the frames do', async () => {
    const el = await mountStrip({ kind: 'guest' })
    const track = el.querySelector('[role="img"]')!
    expect(track.getAttribute('aria-label')).toBe('Sentiment hidden')
    expect(el.querySelector('.strip-signal-meta')).toBeNull()
  })
})

describe('RankStrip keeps the rest state sentence', () => {
  it('says the blind sentence visibly with no wallet line anywhere', async () => {
    const el = await mountStrip({ kind: 'rest' })
    const row3 = el.querySelector('.strip-row3')
    expect(row3!.textContent).toContain('Sentiment hidden until you vote')
    expect(el.textContent).not.toContain('Only a wallet can reveal sentiment.')
  })

  it('names the blind meter as the frames do', async () => {
    const el = await mountStrip({ kind: 'rest' })
    const track = el.querySelector('[role="img"]')!
    expect(track.getAttribute('aria-label')).toBe(
      'Sentiment hidden until you vote',
    )
    expect(el.querySelector('.strip-signal-meta')).toBeNull()
  })
})

describe('RankStrip reveals the meter with the frames vocabulary', () => {
  it('carries the visible positive referent through the meta slot and keeps the accessible name', async () => {
    const el = await mountStrip({
      kind: 'revealed',
      reveal: {
        direction: 'endorse',
        counts: { endorse: 24, flag: 3, ratio: 89 },
      },
    })
    const track = el.querySelector('[role="img"]')!
    expect(track.getAttribute('aria-label')).toBe(
      'Revealed sentiment on this post: 89.0 percent',
    )
    const meta = el.querySelector('.strip-signal-meta')!
    expect(meta.textContent).toBe('positive')
    expect(meta.className).toContain('strip-signal-meta')
    // The published component's figure plus the visible referent
    const signal = el.querySelector('.strip-signal')!
    expect(signal.textContent).toContain('89.0%')
    expect(signal.textContent).toContain('positive')
    expect(el.textContent).not.toContain('\u2014')
  })
})
