/**
 * The bundled editorial faces (DEV-649)
 *
 * The audit verified zero `@font-face` in every built stylesheet and no font
 * assets, so the mockup's editorial faces (Newsreader headers, IBM Plex Mono
 * figures, ADR-004) fell back to the token stack's system faces. These tests
 * pin the stylesheet contract the fix ships: every entrypoint stylesheet
 * declares the two families with names matching the theme token stack
 * verbatim, the popup and side panel load the faces from the extension root
 * through `public/fonts/`, and the shadow stylesheet references the same
 * files through relative paths so Vite inlines them as data URIs, because its
 * CSS is injected as text on x.com, where a root-absolute path would resolve
 * against the host page. No declaration may carry a remote font link, which
 * the page CSP and X's CSP forbid. The build output itself is checked by the
 * artifact grep in the card comment; `npm run verify` runs this suite before
 * the builds, so these tests read the sources.
 *
 * Reference: entrypoints/popup/app.css, entrypoints/sidepanel/app.css,
 * entrypoints/twitter.content/shadow.css, public/fonts/
 */

import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'

/** The three stylesheets the card names, read straight from source */
const POPUP_CSS = readFileSync(
  new URL('../entrypoints/popup/app.css', import.meta.url),
  'utf8',
)
const SIDEPANEL_CSS = readFileSync(
  new URL('../entrypoints/sidepanel/app.css', import.meta.url),
  'utf8',
)
const SHADOW_CSS = readFileSync(
  new URL('../entrypoints/twitter.content/shadow.css', import.meta.url),
  'utf8',
)

const ENTRYPOINT_SHEETS = [
  ['entrypoints/popup/app.css', POPUP_CSS],
  ['entrypoints/sidepanel/app.css', SIDEPANEL_CSS],
  ['entrypoints/twitter.content/shadow.css', SHADOW_CSS],
] as const

/** The latin subset range Google's static service ships for both families */
const LATIN_RANGE =
  'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD'

interface FontFace {
  family: string
  weight: string
  src: string
}

/**
 * The @font-face blocks of a sheet, reduced to the three properties the
 * contract pins. The sheets are flat (no nested braces), so a non-greedy
 * scan is exact, and quoting is normalized because the popup and side panel
 * sheets use different quote styles.
 */
function fontFaces(css: string): FontFace[] {
  const blocks = css.match(/@font-face\s*\{[^}]*\}/g) ?? []
  return blocks.map(block => {
    const family = block.match(/font-family:\s*['"]([^'"]+)['"]/)?.[1] ?? ''
    const weight = block.match(/font-weight:\s*([^;]+);/)?.[1]?.trim() ?? ''
    const src =
      block.match(/src:\s*url\(\s*['"]?([^)'"]+)['"]?\s*\)/)?.[1]?.trim() ?? ''
    return { family, weight, src }
  })
}

/** The woff2 file a declaration's src path points at, resolved to the repo */
function fontFile(src: string): string {
  const relative = src.startsWith('/')
    ? `public${src}`
    : src.replace(/^(\.\.\/)+/, '')
  return new URL(`../${relative}`, import.meta.url).pathname
}

describe('bundled editorial faces', () => {
  it('every entrypoint stylesheet declares the two editorial families', () => {
    for (const [name, css] of ENTRYPOINT_SHEETS) {
      const faces = fontFaces(css)
      expect(faces, name).toHaveLength(3)
      expect(faces.map(face => face.family).sort(), name).toEqual([
        'IBM Plex Mono',
        'IBM Plex Mono',
        'Newsreader',
      ])
    }
  })

  it('the family names match the theme token stack verbatim', () => {
    // The tokens name "Newsreader" and "IBM Plex Mono"
    // (@lotusia/theme tokens.css, ADR-004); a different name would silently
    // fall back to the system faces this card fixes. The popup and shadow
    // sheets quote in double quotes, the side panel sheet in single quotes
    expect(POPUP_CSS).toContain('font-family: "Newsreader"')
    expect(POPUP_CSS).toContain('font-family: "IBM Plex Mono"')
    expect(SHADOW_CSS).toContain('font-family: "Newsreader"')
    expect(SHADOW_CSS).toContain('font-family: "IBM Plex Mono"')
    expect(SIDEPANEL_CSS).toContain("font-family: 'Newsreader'")
    expect(SIDEPANEL_CSS).toContain("font-family: 'IBM Plex Mono'")
  })

  it('Newsreader covers the ladder weights as a variable range', () => {
    for (const [, css] of ENTRYPOINT_SHEETS) {
      const newsreader = fontFaces(css).filter(
        face => face.family === 'Newsreader',
      )
      expect(newsreader, css).toHaveLength(1)
      expect(newsreader[0]?.weight).toBe('400 600')
    }
  })

  it('IBM Plex Mono declares the 400 and 500 static weights', () => {
    for (const [, css] of ENTRYPOINT_SHEETS) {
      const plexWeights = fontFaces(css)
        .filter(face => face.family === 'IBM Plex Mono')
        .map(face => face.weight)
        .sort()
      expect(plexWeights).toEqual(['400', '500'])
    }
  })

  it('the popup and side panel load the faces from the extension root', () => {
    for (const css of [POPUP_CSS, SIDEPANEL_CSS]) {
      const srcs = fontFaces(css).map(face => face.src)
      for (const src of srcs) {
        expect(src.startsWith('/fonts/')).toBe(true)
      }
    }
  })

  it('the shadow stylesheet references the files relatively, never root-absolute', () => {
    // The shadow CSS is injected as text on the x.com document, where a
    // root-absolute /fonts/ URL would resolve against the host page and
    // never reach the extension
    for (const src of fontFaces(SHADOW_CSS).map(face => face.src)) {
      expect(src.startsWith('../../public/fonts/')).toBe(true)
    }
    expect(SHADOW_CSS).not.toContain('url("/fonts/')
    expect(SHADOW_CSS).not.toContain("url('/fonts/")
  })

  it('every declaration carries the latin unicode range', () => {
    // The sheets wrap the range across lines, so whitespace is normalized
    // before the comparison
    const normalize = (value: string) => value.replace(/\s+/g, ' ').trim()
    for (const [, css] of ENTRYPOINT_SHEETS) {
      const blocks = css.match(/@font-face\s*\{[^}]*\}/g) ?? []
      const ranges = blocks.map(block =>
        normalize(block.match(/unicode-range:\s*([^;]+);/)?.[1] ?? ''),
      )
      expect(ranges, css).toHaveLength(3)
      expect(ranges.every(range => range === LATIN_RANGE)).toBe(true)
    }
  })

  it('no declaration ships a remote font link', () => {
    // The extension page CSP and X's CSP forbid remote fonts; the faces are
    // bundled under public/fonts/ instead
    for (const [, css] of ENTRYPOINT_SHEETS) {
      for (const src of fontFaces(css).map(face => face.src)) {
        expect(src.startsWith('http')).toBe(false)
      }
    }
  })

  it('every referenced woff2 file exists and is a real woff2', () => {
    for (const [, css] of ENTRYPOINT_SHEETS) {
      for (const src of fontFaces(css).map(face => face.src)) {
        const file = fontFile(src)
        expect(existsSync(file), file).toBe(true)
        // The woff2 signature is the ASCII "wOF2" in the first four bytes
        const magic = readFileSync(file).subarray(0, 4).toString('latin1')
        expect(magic, file).toBe('wOF2')
      }
    }
  })

  it('the OFL license note sits beside the fonts', () => {
    const note = new URL('../public/fonts/LICENSE-OFL.md', import.meta.url)
    expect(existsSync(note)).toBe(true)
    const text = readFileSync(note, 'utf8')
    expect(text).toContain('Newsreader')
    expect(text).toContain('IBM Plex Mono')
    expect(text).toContain('Open Font License')
  })
})
