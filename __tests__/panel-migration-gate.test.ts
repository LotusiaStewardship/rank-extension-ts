/**
 * Unit: the side panel migration gate decisions and copy (DEV-764).
 *
 * The panel shell and its wallet-touching pages read the same pending
 * condition as the popup and content script: a stored seed phrase with
 * the completion marker absent. The state mapping and notice copy stay
 * pure so the surfaces and their tests agree.
 */
import { describe, it, expect } from 'vitest'
import {
  PANEL_MIGRATION_GATE_COPY,
  panelGateStateFromPending,
} from '@/components/pages/panel/panel-migration-gate'

describe('panelGateStateFromPending', () => {
  it('maps the pending condition to the panel gate states', () => {
    expect(panelGateStateFromPending(true)).toBe('pending')
    expect(panelGateStateFromPending(false)).toBe('ready')
  })
})

describe('the panel migration gate copy', () => {
  it('names the shared condition and where the migration finishes', () => {
    expect(PANEL_MIGRATION_GATE_COPY.label).toBe('Migration pending')
    expect(PANEL_MIGRATION_GATE_COPY.claim).toContain(
      'The wallet migration must finish before using the workspace.',
    )
    expect(PANEL_MIGRATION_GATE_COPY.claim).toContain('popup')
  })

  it('carries no em dashes, en dashes, or emojis', () => {
    const copy = Object.values(PANEL_MIGRATION_GATE_COPY).join(' ')
    expect(copy).not.toMatch(/[\u2014\u2013]/)
    expect(copy).not.toMatch(/\p{Extended_Pictographic}/u)
  })
})
