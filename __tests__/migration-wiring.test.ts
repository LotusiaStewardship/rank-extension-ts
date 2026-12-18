/**
 * Wiring: the v1-to-v2 migration gate across surfaces (DEV-670, DEV-764).
 *
 * The background entrypoint, the popup shell, the onboarding flow, and
 * the content script cannot be imported in a node test (WXT's globals
 * and extension APIs run at import time), so their wiring is pinned from
 * the source the same way the island theme wiring is pinned: lifecycle
 * detection on install/update/startup, the popup's gate ordering and
 * marker-only continue, onboarding completion writing the marker, and
 * the content script watching the marker before offering votes. The
 * side panel's gate hook and surfaces are pinned the same way.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (relative: string): string =>
  readFileSync(path.join(ROOT, relative), 'utf8')

const BACKGROUND_INDEX = read('entrypoints/background/index.ts')
const APP_SOURCE = read('entrypoints/popup/App.vue')
const MIGRATION_SOURCE = read('entrypoints/popup/migration/Migration.vue')
const ONBOARDING_SOURCE = read('entrypoints/popup/onboarding/Onboarding.vue')
const CONTENT_INDEX = read('entrypoints/twitter.content/index.ts')
const PANEL_SOURCE = read('components/layouts/Panel.vue')
const OVERVIEW_SOURCE = read('components/pages/panel/OverviewPage.vue')
const WALLET_SOURCE = read('components/pages/panel/WalletPage.vue')
const SETTINGS_SOURCE = read('components/pages/panel/SettingsPage.vue')
const PANEL_GATE_HOOK = read('components/pages/panel/use-migration-gate.ts')
const PANEL_GATE_NOTICE = read(
  'components/pages/panel/PanelMigrationGate.vue',
)

/** The slice of a source file between two markers */
function between(source: string, start: string, end: string): string {
  const from = source.indexOf(start)
  const to = source.indexOf(end, from + start.length)
  if (from === -1 || to === -1) {
    throw new Error(`markers not found: ${start} .. ${end}`)
  }
  return source.slice(from, to)
}

describe('the background lifecycle detection', () => {
  it('registers runtime.onInstalled and runtime.onStartup handlers', () => {
    expect(BACKGROUND_INDEX).toContain(
      'browser.runtime.onInstalled.addListener',
    )
    expect(BACKGROUND_INDEX).toContain('browser.runtime.onStartup.addListener')
  })

  it('branches on the install and update reasons', () => {
    const listener = between(
      BACKGROUND_INDEX,
      'browser.runtime.onInstalled.addListener',
      'browser.runtime.onStartup.addListener',
    )
    expect(listener).toContain("reason === 'install'")
    expect(listener).toContain("reason === 'update'")
    expect(listener).toContain('runMigrationDetection(reason)')
  })

  it('detects v1 presence from local:wallet:seedPhrase plus the marker', () => {
    const detection = between(
      BACKGROUND_INDEX,
      'async function runMigrationDetection',
      'function validateMessageSender',
    )
    expect(detection).toContain('walletStore.hasSeedPhrase()')
    expect(detection).toContain('migrationStore.getCompleted()')
    expect(detection).toContain('migrationLifecycleAction')
    expect(detection).toContain('migrationStore.setCompleted(true)')
  })

  it('refuses a content-script vote while the migration is pending', () => {
    const castHandler = between(
      BACKGROUND_INDEX,
      "'content-script:submitRankVote'",
      'panel:getVoteLedger',
    )
    expect(castHandler).toContain('migrationStore.needsMigration()')
  })
})

describe('the background wallet handler guards (DEV-765)', () => {
  /** The handler registration source between two message keys */
  function handlerBetween(from: string, to: string): string {
    return between(BACKGROUND_INDEX, `'${from}'`, `'${to}'`)
  }

  const guardedHandlers: Array<[string, string]> = [
    ['popup:loadSigningKey', 'popup:initializeWallet'],
    ['popup:needsUtxoConsolidation', 'popup:defragWallet'],
    ['popup:defragWallet', 'popup:sendLotus'],
    ['popup:sendLotus', 'content-script:submitRankVote'],
  ]

  for (const [from, to] of guardedHandlers) {
    it(`refuses ${from} while the migration is pending`, () => {
      const handler = handlerBetween(from, to)
      expect(handler).toContain('migrationStore.needsMigration()')
      expect(handler).toContain('The wallet migration must finish before')
    })
  }

  it('refuses the recovery phrase reveal while the migration is pending', () => {
    const handler = between(
      BACKGROUND_INDEX,
      "'popup:loadSeedPhrase'",
      '// Load wallet state',
    )
    expect(handler).toContain('migrationStore.needsMigration()')
    expect(handler).toContain(
      'The wallet migration must finish before revealing the recovery phrase.',
    )
  })

  it('documents the read-only wallet state exemption', () => {
    const handler = between(
      BACKGROUND_INDEX,
      'Load the wallet state from the wallet manager.',
      'popup:needsUtxoConsolidation',
    )
    expect(handler).toContain('Exempt from the migration guard')
    expect(handler).not.toContain('needsMigration()')
  })

  it('keeps the restore handler open for the recovery import path', () => {
    const handler = between(
      BACKGROUND_INDEX,
      'Initialize the seed phrase for the wallet manager.',
      'popup:loadWalletState',
    )
    expect(handler).toContain('popup recovery import path')
    expect(handler).not.toContain('needsMigration()')
  })

  it('documents the public script payload exemption', () => {
    const handler = between(
      BACKGROUND_INDEX,
      'Get the 20-byte P2PKH (scriptPayload) from the wallet manager.',
      'popup:loadSeedPhrase',
    )
    expect(handler).toContain('Exempt from the migration guard')
    expect(handler).not.toContain('needsMigration()')
  })
})

describe('the popup surface gate', () => {
  it('resolves the migration surface from the seed phrase and the marker', () => {
    const startSurface = between(
      APP_SOURCE,
      'async function startSurface',
      'async function initialize',
    )
    expect(startSurface).toContain('walletStore.hasSeedPhrase()')
    expect(startSurface).toContain('migrationStore.getCompleted()')
    expect(startSurface).toContain(
      'resolveStartSurface(hasSeedPhrase, migrationCompleted)',
    )
    expect(startSurface).toContain("surface === 'migration'")
    expect(startSurface).toContain('migrationStore.getSummary()')
    expect(startSurface).toContain('showMigration.value = true')
  })

  it('renders the migration screen before onboarding and the glance', () => {
    const migrationIndex = APP_SOURCE.indexOf('<Migration')
    const onboardingIndex = APP_SOURCE.indexOf('<Onboarding')
    const glanceIndex = APP_SOURCE.indexOf('<GlanceHeader')
    expect(migrationIndex).toBeGreaterThan(-1)
    expect(onboardingIndex).toBeGreaterThan(migrationIndex)
    expect(glanceIndex).toBeGreaterThan(onboardingIndex)
  })

  it('hands off to the glance without re-initializing from a phrase', () => {
    const completeMigration = between(
      APP_SOURCE,
      'async function completeMigration',
      'function startMigrationImport',
    )
    expect(completeMigration).toContain('showMigration.value = false')
    expect(completeMigration).toContain('await initialize()')
    expect(completeMigration).not.toContain('initializeWallet')
    expect(completeMigration).not.toContain('backupConfirmed')
  })

  it('routes a failed migration to the import step directly', () => {
    const startImport = between(
      APP_SOURCE,
      'function startMigrationImport',
      'async function completeOnboarding',
    )
    expect(startImport).toContain("onboardingStartStep.value = 'import'")
    expect(startImport).toContain('showOnboarding.value = true')
    expect(APP_SOURCE).toContain(':initial-step="onboardingStartStep"')
  })
})

describe('the migration screen writes the marker only', () => {
  it('calls setCompleted(true) and never routes through initializeWallet', () => {
    expect(MIGRATION_SOURCE).toContain('migrationStore.setCompleted(true)')
    expect(MIGRATION_SOURCE).not.toContain('initializeWallet(')
    expect(MIGRATION_SOURCE).not.toContain('walletMessaging')
    expect(MIGRATION_SOURCE).not.toContain('sendMessage')
    expect(MIGRATION_SOURCE).not.toContain('setBackupConfirmed')
  })
})

describe('fresh onboarding completion writes the marker', () => {
  it('writes the marker before emitting complete', () => {
    const done = between(
      ONBOARDING_SOURCE,
      'async function done',
      'async function openPanel',
    )
    expect(done).toContain('migrationStore.setCompleted(true)')
    expect(done.indexOf('setCompleted(true)')).toBeLessThan(
      done.indexOf("emit('complete')"),
    )
  })

  it('opens on the initial step the migration failure path asks for', () => {
    expect(ONBOARDING_SOURCE).toContain("props.initialStep ?? 'welcome'")
  })
})

describe('the content script vote gate', () => {
  it('reads and watches the marker and passes it into the strip state', () => {
    expect(CONTENT_INDEX).toContain('migrationStore.getCompleted()')
    expect(CONTENT_INDEX).toContain('migrationStore.completedStorageItem.watch')
    expect(CONTENT_INDEX).toContain('MIGRATION_COMPLETED = completed === true')
    expect(CONTENT_INDEX).toContain('migrationCompleted: MIGRATION_COMPLETED')
  })

  it('keeps the cast handler closed until the wallet and marker are ready', () => {
    expect(CONTENT_INDEX).toContain(
      'if (!SCRIPT_PAYLOAD || !MIGRATION_COMPLETED)',
    )
  })
})

describe('the panel surface gate (DEV-764)', () => {
  it('reads the shared pending condition and watches the marker in the gate hook', () => {
    expect(PANEL_GATE_HOOK).toContain('migrationStore.needsMigration()')
    expect(PANEL_GATE_HOOK).toContain(
      'migrationStore.completedStorageItem.watch',
    )
    expect(PANEL_GATE_HOOK).toContain('panelGateStateFromPending')
  })

  it('blocks the shell render until the gate is ready', () => {
    expect(PANEL_SOURCE).toContain('usePanelMigrationGate')
    expect(PANEL_SOURCE).toContain("gate === 'pending'")
    expect(PANEL_SOURCE).toContain("gate === 'ready'")
    expect(PANEL_SOURCE).toContain('PanelMigrationGate')
  })

  it('guards every wallet-touching panel page before its actions', () => {
    for (const source of [OVERVIEW_SOURCE, WALLET_SOURCE, SETTINGS_SOURCE]) {
      expect(source).toContain('usePanelMigrationGate')
      expect(source).toContain('canOperate()')
      expect(source).toContain('PanelMigrationGate')
    }
  })

  it('renders the pending copy through the published notice primitive', () => {
    expect(PANEL_GATE_NOTICE).toContain('LInlineNotice')
    expect(PANEL_GATE_NOTICE).toContain('PANEL_MIGRATION_GATE_COPY')
  })
})
