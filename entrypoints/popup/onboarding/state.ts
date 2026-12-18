/**
 * The onboarding flow's pure decisions (DEV-634).
 *
 * The first run is six steps at 380x600 (mockup frames 6 to 12): welcome,
 * create or import, confirm the backup, register or not now, vote amount,
 * ready. Everything here is a pure function of its inputs so the rendered
 * states and the writes stay unit testable outside the browser; the
 * component that renders them lives in
 * `entrypoints/popup/onboarding/Onboarding.vue`. The import rule matches
 * the popup's own Settings rule (v1 `validateSeedPhrase`): a BIP39
 * mnemonic the wallet module accepts, within the supported word count.
 * The import step asks for the twelve words one field at a time
 * (DEV-647, patterned on lotus-web-wallet's restore modal); each word is
 * checked against the BIP39 English wordlist the wallet module itself
 * carries, and the assembled phrase still goes through
 * `evaluateImportPhrase`, so the phrase rule is written once. A paste
 * path stays beside the grid for 15, 18, 21, and 24 word phrases.
 * Registration reuses the one opt-in path the Settings page uses; voting
 * works either way, so registration is never a gate.
 */
import { english } from 'xpi-ts/lib/bitcore/mnemonic/words/english'
import { WALLET_BIP39_MIN_WORDS, WALLET_BIP39_MAX_WORDS } from '@/utils/constants'
import { WalletBuilder } from '@/entrypoints/background/modules/wallet'
import { isV1MigrationPending } from '@/entrypoints/background/modules/migration'
import { isValidVoteAmountXPI } from '@/components/settings/panel-validation'

/**
 * Local types
 */
/** The seven screens; `seed` and `import` share step 2 of the strip */
export type OnboardingStep =
  | 'welcome'
  | 'seed'
  | 'import'
  | 'confirm'
  | 'register'
  | 'voteAmount'
  | 'ready'

/** One step strip segment: completed, current, or still ahead */
export type StripState = 'done' | 'now' | 'todo'

/** The import field's lifecycle: untouched, rejected with a reason, or acceptable */
export type ImportEvaluation = {
  status: 'idle' | 'error' | 'ready'
  /** The rejection reason; present only on `error` */
  error?: string
  /** The trimmed phrase; present only on `ready` */
  phrase?: string
}

/** One word field's verdict: untouched, not a wordlist word, or a word */
export type ImportWordVerdict = 'idle' | 'error' | 'ok'

/** The deps the registration round needs; injected so tests run without messaging */
export type RegistrationDeps = {
  /** Read the mined instance id */
  getInstanceId: () => Promise<string>
  /** Fetch the signing key over the extension's own channel */
  loadSigningKey: () => Promise<string>
  /** Sign the instance id with the key */
  sign: (payload: string, signingKey: string) => string
  /** Hand the opt-in and its signature to the background handler */
  register: (data: { optin: boolean; signature: string }) => Promise<void>
}

/**
 * Constants
 */
/** The six steps the strip shows; create and import share one segment */
export const ONBOARDING_STEP_TOTAL = 6
/** The vote amount presets the onboarding offers (mockup frame 11) */
export const VOTE_AMOUNT_PRESETS = ['10', '100', '500'] as const
/** The word fields the import grid asks for; longer phrases use the paste path */
export const IMPORT_WORD_SLOTS = 12

/**
 * View computed properties
 */
/** The 1-based step number the header count and caption show */
const STEP_NUMBERS: Record<OnboardingStep, number> = {
  welcome: 1,
  seed: 2,
  import: 2,
  confirm: 3,
  register: 4,
  voteAmount: 5,
  ready: 6,
}

/** The caption's step names */
const STEP_LABELS: Record<OnboardingStep, string> = {
  welcome: 'Welcome',
  seed: 'Create',
  import: 'Import',
  confirm: 'Confirm',
  register: 'Register',
  voteAmount: 'Vote amount',
  ready: 'Ready',
}

/**
 * Functions
 */
/**
 * The step number a screen shows, 1 through 6
 * @param step - The screen the flow is on
 * @returns {number} The 1-based step number
 */
export const stepNumberOf = (step: OnboardingStep): number =>
  STEP_NUMBERS[step]

/**
 * The caption a screen shows under the strip
 * @param step - The screen the flow is on
 * @returns {string} The `Step 2 of 6 · Import` caption
 */
export const stepCaption = (step: OnboardingStep): string =>
  `Step ${STEP_NUMBERS[step]} of ${ONBOARDING_STEP_TOTAL} · ${STEP_LABELS[step]}`

/**
 * The six strip segments for a screen: everything before the step is
 * done, the step's own segment is current, the rest are ahead
 * @param step - The screen the flow is on
 * @returns {StripState[]} Exactly six segment states
 */
export const stepStrip = (step: OnboardingStep): StripState[] => {
  const current = STEP_NUMBERS[step]
  return Array.from({ length: ONBOARDING_STEP_TOTAL }, (_, index) => {
    const position = index + 1
    if (position < current) {
      return 'done'
    }
    return position === current ? 'now' : 'todo'
  })
}

/** The three surfaces the popup shell can open on */
export type StartSurface = 'wallet' | 'onboarding' | 'migration'

/**
 * Which surface the popup opens on: an upgraded v1 wallet (seed phrase
 * present, migration marker absent) opens on the migration gate before
 * anything else; a migrated or fresh wallet with a seed goes straight to
 * the glance (its backup reminder covers an unconfirmed backup); a first
 * run enters the onboarding flow
 * @param hasSeedPhrase - Whether a wallet seed is already stored
 * @param migrationCompleted - Whether the migration marker is set
 * @returns {StartSurface} The surface to render
 */
export const resolveStartSurface = (
  hasSeedPhrase: boolean,
  migrationCompleted: boolean,
): StartSurface => {
  if (isV1MigrationPending(hasSeedPhrase, migrationCompleted)) {
    return 'migration'
  }
  return hasSeedPhrase ? 'wallet' : 'onboarding'
}

/**
 * Split a phrase into its words, tolerating the whitespace a pasted or
 * copied phrase usually carries
 * @param phrase - The phrase as typed or generated
 * @returns {string[]} The words in order
 */
export const seedWords = (phrase: string): string[] =>
  phrase.trim().length > 0 ? phrase.trim().split(/\s+/) : []

/** The ordinals the confirm step's error line uses */
const ORDINALS = [
  'first',
  'second',
  'third',
  'fourth',
  'fifth',
  'sixth',
  'seventh',
  'eighth',
  'ninth',
  'tenth',
  'eleventh',
  'twelfth',
] as const

/**
 * The spoken ordinal of a word position, for the confirm error line
 * @param position - The 1-based word position
 * @returns {string} `seventh` for 7
 */
export const seedWordOrdinal = (position: number): string =>
  ORDINALS[position - 1] ?? String(position)

/**
 * Pick the three word positions the confirm step asks for, distinct and
 * ascending. The random source is injectable so tests pin the picking
 * without mocking Math.random globally.
 * @param random - Uniform source in [0, 1); defaults to Math.random
 * @returns {number[]} Three distinct positions from 1 to 12, ascending
 */
export const pickConfirmPositions = (
  random: () => number = Math.random,
): number[] => {
  const pool = Array.from({ length: 12 }, (_, index) => index + 1)
  const picked: number[] = []
  while (pool.length > 0 && picked.length < 3) {
    const index = Math.floor(random() * pool.length)
    const [position] = pool.splice(index, 1)
    if (position !== undefined) {
      picked.push(position)
    }
  }
  return picked.sort((first, second) => first - second)
}

/**
 * The confirm step's heading for a set of positions
 * @param positions - The 1-based word positions, ascending
 * @returns {string} `Confirm words 3, 7, and 11.`
 */
export const confirmTitle = (positions: number[]): string => {
  const [first, second, third] = positions
  return `Confirm words ${first}, ${second}, and ${third}.`
}

/**
 * Evaluate one confirm input against the phrase's word at that position
 * @param position - The 1-based word position the field asks for
 * @param expected - The word at that position
 * @param typed - What the user typed
 * @returns {'idle' | 'error' | 'ok'} Untouched while empty, then a verdict
 */
export const evaluateConfirmInput = (
  position: number,
  expected: string,
  typed: string,
): 'idle' | 'error' | 'ok' => {
  if (typed.length === 0) {
    return 'idle'
  }
  return typed.trim() === expected ? 'ok' : 'error'
}

/**
 * The confirm step's error line for a mismatched input
 * @param position - The 1-based word position that failed
 * @returns {string} `Does not match. Check the seventh word you wrote down.`
 */
export const confirmErrorLine = (position: number): string =>
  `Does not match. Check the ${seedWordOrdinal(position)} word you wrote down.`

/**
 * True when every confirm answer matches the phrase's word
 * @param phrase - The phrase the flow generated
 * @param positions - The 1-based word positions being asked
 * @param answers - The typed answers, in the positions' order
 * @returns {boolean} Whether the confirm gate opens
 */
export const confirmWordsMatch = (
  phrase: string,
  positions: number[],
  answers: string[],
): boolean => {
  const words = seedWords(phrase)
  return positions.every((position, index) => {
    const expected = words[position - 1]
    const typed = answers[index]
    return typed !== undefined && typed.trim().length > 0 && typed.trim() === expected
  })
}

/**
 * Evaluate a pasted phrase for the import step: the word count is checked
 * first so an 11-word paste answers with the count it is short, then the
 * phrase itself must be a mnemonic the wallet module can restore from.
 * Nothing is stored until the user acts on a ready evaluation.
 * @param raw - The phrase as pasted
 * @returns {ImportEvaluation} The field's status, reason, and trimmed phrase
 */
export const evaluateImportPhrase = (raw: string): ImportEvaluation => {
  const phrase = raw.trim()
  if (phrase.length === 0) {
    return { status: 'idle' }
  }
  const wordCount = seedWords(phrase).length
  if (wordCount < WALLET_BIP39_MIN_WORDS) {
    return {
      status: 'error',
      error: `That phrase has ${wordCount} words. A recovery phrase has 12.`,
    }
  }
  if (wordCount > WALLET_BIP39_MAX_WORDS) {
    return {
      status: 'error',
      error: `That phrase has ${wordCount} words. A recovery phrase has at most 24.`,
    }
  }
  try {
    if (!WalletBuilder.isValidSeedPhrase(phrase)) {
      return {
        status: 'error',
        error: 'That phrase is not a valid recovery phrase.',
      }
    }
  } catch (e) {
    console.warn('evaluateImportPhrase: validation failed:', e)
    return {
      status: 'error',
      error: 'That phrase is not a valid recovery phrase.',
    }
  }
  return { status: 'ready', phrase }
}

/** The BIP39 English wordlist the wallet module itself carries, as a set */
const ENGLISH_WORDS: ReadonlySet<string> = new Set(english)

/**
 * Normalize one typed word the way the wordlist spells it: trimmed and
 * lowercased, so `Zoo ` and `zoo` meet the same check
 * @param word - The word as typed
 * @returns {string} The normalized word
 */
export const normalizeSeedWord = (word: string): string =>
  word.trim().toLowerCase()

/**
 * True when a word is in the BIP39 English wordlist. This is the per
 * field half of the import check; the phrase half stays in
 * `evaluateImportPhrase`, so the mnemonic rule is written once.
 * @param word - The word as typed
 * @returns {boolean} Whether the wordlist carries the word
 */
export const isValidEnglishWord = (word: string): boolean =>
  ENGLISH_WORDS.has(normalizeSeedWord(word))

/**
 * Evaluate one import word field: untouched while empty, then a verdict.
 * A verdict of `ok` is what lets the field hand focus to the next one; a
 * verdict of `error` only marks the field and never advances.
 * @param typed - The field's contents
 * @returns {'idle' | 'error' | 'ok'} The field's verdict
 */
export const evaluateImportWord = (typed: string): ImportWordVerdict => {
  const word = normalizeSeedWord(typed)
  if (word.length === 0) {
    return 'idle'
  }
  return ENGLISH_WORDS.has(word) ? 'ok' : 'error'
}

/**
 * Assemble the twelve word fields into the phrase the existing rule
 * evaluates, in order, normalized
 * @param words - The fields' contents, in order
 * @returns {string} The single-spaced phrase
 */
export const phraseFromImportWords = (words: string[]): string =>
  words.map(normalizeSeedWord).join(' ')

/**
 * The registration round the Register step runs: sign the mined instance
 * id with the wallet signing key and hand the signature to the background
 * handler, the one path the Settings page uses. A missing instance id
 * answers false and nothing is sent; a failed round throws, and the
 * caller's catch shows the same quiet line. Registration is never a gate.
 * @param deps - The injected round pieces
 * @returns {Promise<boolean>} Whether the opt-in was sent with a signature
 */
export const submitRegistration = async (
  deps: RegistrationDeps,
): Promise<boolean> => {
  const instanceId = await deps.getInstanceId()
  if (!instanceId) {
    console.warn('onboarding: no instance id to register')
    return false
  }
  const signingKey = await deps.loadSigningKey()
  const signature = deps.sign(instanceId, signingKey)
  await deps.register({ optin: true, signature })
  return true
}

/**
 * Normalize a typed vote amount to the value the setting stores: a
 * trimmed positive amount of at least 1 XPI, the rule the workspace
 * settings applies. An invalid amount answers undefined and the step's
 * action stays disabled.
 * @param raw - The amount as typed by the user
 * @returns {string | undefined} The stored value, or undefined when invalid
 */
export const normalizedVoteAmount = (raw: string): string | undefined => {
  const value = raw.trim()
  if (!isValidVoteAmountXPI(value)) {
    return undefined
  }
  return value
}
