/**
 * Unit: the onboarding flow's pure decisions (DEV-634).
 *
 * entrypoints/popup/onboarding/state.ts carries the first run's
 * rendered decisions: the six-segment strip and its caption, the start
 * surface the popup shell resolves (an existing wallet skips the flow),
 * the confirm word picking, the import validation the v1 Settings rule
 * backs, the registration round's shape, and the vote amount rule the
 * workspace settings applies. Valid phrases in this suite are generated
 * at runtime; no valid recovery phrase is written into the artifact.
 */

import { describe, it, expect, vi } from 'vitest'
import { WalletBuilder } from '@/entrypoints/background/modules/wallet'
import {
  IMPORT_WORD_SLOTS,
  ONBOARDING_STEP_TOTAL,
  confirmErrorLine,
  confirmTitle,
  confirmWordsMatch,
  evaluateConfirmInput,
  evaluateImportPhrase,
  evaluateImportWord,
  isValidEnglishWord,
  normalizeSeedWord,
  normalizedVoteAmount,
  phraseFromImportWords,
  pickConfirmPositions,
  resolveStartSurface,
  seedWordOrdinal,
  seedWords,
  stepCaption,
  stepNumberOf,
  stepStrip,
  submitRegistration,
  VOTE_AMOUNT_PRESETS,
} from '@/entrypoints/popup/onboarding/state'

describe('step numbering', () => {
  it('shares step 2 between the create and import screens', () => {
    expect(stepNumberOf('welcome')).toBe(1)
    expect(stepNumberOf('seed')).toBe(2)
    expect(stepNumberOf('import')).toBe(2)
    expect(stepNumberOf('confirm')).toBe(3)
    expect(stepNumberOf('register')).toBe(4)
    expect(stepNumberOf('voteAmount')).toBe(5)
    expect(stepNumberOf('ready')).toBe(6)
  })

  it('renders the caption with the step number and name', () => {
    expect(stepCaption('welcome')).toBe('Step 1 of 6 · Welcome')
    expect(stepCaption('import')).toBe('Step 2 of 6 · Import')
    expect(stepCaption('voteAmount')).toBe('Step 5 of 6 · Vote amount')
  })

  it('always renders exactly six strip segments', () => {
    expect(ONBOARDING_STEP_TOTAL).toBe(6)
    for (const step of [
      'welcome',
      'seed',
      'import',
      'confirm',
      'register',
      'voteAmount',
      'ready',
    ] as const) {
      expect(stepStrip(step)).toHaveLength(6)
    }
  })

  it('marks the segments before the step done and the rest ahead', () => {
    expect(stepStrip('welcome')).toEqual([
      'now',
      'todo',
      'todo',
      'todo',
      'todo',
      'todo',
    ])
    expect(stepStrip('confirm')).toEqual([
      'done',
      'done',
      'now',
      'todo',
      'todo',
      'todo',
    ])
    expect(stepStrip('ready')).toEqual([
      'done',
      'done',
      'done',
      'done',
      'done',
      'now',
    ])
  })
})

describe('resolveStartSurface', () => {
  it('opens a migrated or existing wallet straight on the glance', () => {
    expect(resolveStartSurface(true, true)).toBe('wallet')
  })

  it('opens a first run on the onboarding flow', () => {
    expect(resolveStartSurface(false, false)).toBe('onboarding')
    expect(resolveStartSurface(false, true)).toBe('onboarding')
  })

  it('opens an upgraded v1 wallet on the migration gate', () => {
    expect(resolveStartSurface(true, false)).toBe('migration')
  })
})

describe('seedWords', () => {
  it('splits on the whitespace a pasted phrase carries', () => {
    expect(seedWords('  lotus  quill   vault ')).toEqual([
      'lotus',
      'quill',
      'vault',
    ])
  })

  it('answers no words for an empty paste', () => {
    expect(seedWords('   ')).toEqual([])
  })
})

describe('pickConfirmPositions', () => {
  it('picks three distinct ascending positions from 1 to 12', () => {
    const positions = pickConfirmPositions(Math.random)
    expect(positions).toHaveLength(3)
    expect(new Set(positions).size).toBe(3)
    expect(positions[0]! >= 1).toBe(true)
    expect(positions[2]! <= 12).toBe(true)
    expect([...positions]).toEqual(positions)
  })

  it('follows the injected random source', () => {
    // a source walking 0, then 0.5, then 0.9 over a shrinking pool
    let call = 0
    const positions = pickConfirmPositions(() => [0, 0.5, 0.9][call++]!)
    expect(positions).toEqual([1, 7, 12])
  })
})

describe('the confirm gate', () => {
  it('names the positions it asks for', () => {
    expect(confirmTitle([3, 7, 11])).toBe('Confirm words 3, 7, and 11.')
  })

  it('leaves an untouched field idle and a matching field ok', () => {
    expect(evaluateConfirmInput(3, 'vault', '')).toBe('idle')
    expect(evaluateConfirmInput(3, 'vault', 'vault')).toBe('ok')
    expect(evaluateConfirmInput(3, 'vault', ' vault ')).toBe('ok')
    expect(evaluateConfirmInput(3, 'vault', 'harbor')).toBe('error')
  })

  it('names the failed position the way the mockup does', () => {
    expect(confirmErrorLine(7)).toBe(
      'Does not match. Check the seventh word you wrote down.',
    )
    expect(seedWordOrdinal(1)).toBe('first')
    expect(seedWordOrdinal(12)).toBe('twelfth')
  })

  it('opens only when every answer matches the phrase', () => {
    // generated at run time; the artifact carries no valid phrase
    const phrase = WalletBuilder.newMnemonic().toString()
    const words = seedWords(phrase)
    expect(confirmWordsMatch(phrase, [2, 8, 12], words.slice(0, 3))).toBe(false)
    expect(
      confirmWordsMatch(phrase, [2, 8, 12], [
        words[1]!,
        words[7]!,
        words[11]!,
      ]),
    ).toBe(true)
    expect(confirmWordsMatch(phrase, [2, 8, 12], ['', words[7]!, words[11]!])).toBe(
      false,
    )
  })
})

describe('evaluateImportPhrase', () => {
  it('leaves an empty paste idle', () => {
    expect(evaluateImportPhrase('')).toEqual({ status: 'idle' })
    expect(evaluateImportPhrase('   ')).toEqual({ status: 'idle' })
  })

  it('answers a short paste with the count it is short', () => {
    const evaluation = evaluateImportPhrase('lotus quill vault ember orbit steward cinder harbor tessera meridian almanac')
    expect(evaluation.status).toBe('error')
    expect(evaluation.error).toBe(
      'That phrase has 11 words. A recovery phrase has 12.',
    )
  })

  it('answers an overlong paste with the supported maximum', () => {
    const words = Array.from({ length: 25 }, (_, index) => `word${index}`)
    const evaluation = evaluateImportPhrase(words.join(' '))
    expect(evaluation.status).toBe('error')
    expect(evaluation.error).toBe(
      'That phrase has 25 words. A recovery phrase has at most 24.',
    )
  })

  it('rejects a twelve-word run that is not a mnemonic', () => {
    const evaluation = evaluateImportPhrase(
      'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu',
    )
    expect(evaluation.status).toBe('error')
    expect(evaluation.error).toBe('That phrase is not a valid recovery phrase.')
  })

  it('accepts a phrase the wallet module can restore from', () => {
    // generated at run time; the artifact carries no valid phrase
    const phrase = WalletBuilder.newMnemonic().toString()
    const evaluation = evaluateImportPhrase(`  ${phrase}  `)
    expect(evaluation.status).toBe('ready')
    expect(evaluation.phrase).toBe(phrase)
  })
})

describe('the import word fields (DEV-647)', () => {
  it('asks for twelve fields', () => {
    expect(IMPORT_WORD_SLOTS).toBe(12)
  })

  it('normalizes a word the way the wordlist spells it', () => {
    expect(normalizeSeedWord('  Zoo ')).toBe('zoo')
    expect(normalizeSeedWord('ABANDON')).toBe('abandon')
  })

  it('accepts the words a generated phrase is made of', () => {
    // generated at run time; the artifact carries no valid phrase
    const words = seedWords(WalletBuilder.newMnemonic().toString())
    expect(words).toHaveLength(12)
    for (const word of words) {
      expect(isValidEnglishWord(word)).toBe(true)
      expect(evaluateImportWord(word)).toBe('ok')
    }
  })

  it('rejects a word the wordlist does not carry', () => {
    expect(evaluateImportWord('qqqqq')).toBe('error')
    expect(evaluateImportWord('not a word')).toBe('error')
    expect(isValidEnglishWord('qqqqq')).toBe(false)
  })

  it('accepts a wordlist word regardless of case or padding', () => {
    // `abandon` and `zoo` pin the wordlist ends the BIP39 spec fixes
    expect(evaluateImportWord(' abandon ')).toBe('ok')
    expect(evaluateImportWord('ZOO')).toBe('ok')
    expect(isValidEnglishWord(' Zoo ')).toBe(true)
  })

  it('leaves an empty field idle instead of marking it', () => {
    expect(evaluateImportWord('')).toBe('idle')
    expect(evaluateImportWord('   ')).toBe('idle')
  })

  it('assembles the fields into the phrase the existing rule evaluates', () => {
    const words = seedWords(WalletBuilder.newMnemonic().toString())
    expect(phraseFromImportWords(words)).toBe(words.join(' '))
    expect(
      phraseFromImportWords([`  ${words[0]!.toUpperCase()} `, words[1]!]),
    ).toBe(`${words[0]} ${words[1]}`)
    expect(phraseFromImportWords([])).toBe('')
  })

  it('keeps the assembled phrase on the one validation path', () => {
    const words = seedWords(WalletBuilder.newMnemonic().toString())
    const evaluation = evaluateImportPhrase(phraseFromImportWords(words))
    expect(evaluation.status).toBe('ready')
    expect(evaluation.phrase).toBe(words.join(' '))
  })
})

describe('submitRegistration', () => {
  it('signs the instance id and sends the opt-in with the signature', async () => {
    const deps = {
      getInstanceId: vi.fn(async () => 'instance-id'),
      loadSigningKey: vi.fn(async () => 'test-wif'),
      sign: vi.fn((payload: string, signingKey: string) => `sig(${payload},${signingKey})`),
      register: vi.fn(async () => undefined),
    }
    const sent = await submitRegistration(deps)
    expect(sent).toBe(true)
    expect(deps.sign).toHaveBeenCalledWith('instance-id', 'test-wif')
    expect(deps.register).toHaveBeenCalledWith({
      optin: true,
      signature: 'sig(instance-id,test-wif)',
    })
  })

  it('answers false without registering when no instance id is mined', async () => {
    const deps = {
      getInstanceId: vi.fn(async () => ''),
      loadSigningKey: vi.fn(async () => 'test-wif'),
      sign: vi.fn(() => 'sig'),
      register: vi.fn(async () => undefined),
    }
    const sent = await submitRegistration(deps)
    expect(sent).toBe(false)
    expect(deps.register).not.toHaveBeenCalled()
  })

  it('propagates a failed round for the caller to quiet down', async () => {
    const deps = {
      getInstanceId: vi.fn(async () => 'instance-id'),
      loadSigningKey: vi.fn(async () => 'test-wif'),
      sign: vi.fn(() => 'sig'),
      register: vi.fn(async () => {
        throw new Error('channel closed')
      }),
    }
    await expect(submitRegistration(deps)).rejects.toThrow('channel closed')
  })
})

describe('normalizedVoteAmount', () => {
  it('keeps the workspace settings rule: a finite amount of at least 1', () => {
    expect(normalizedVoteAmount('100')).toBe('100')
    expect(normalizedVoteAmount(' 10 ')).toBe('10')
    expect(normalizedVoteAmount('1')).toBe('1')
    expect(normalizedVoteAmount('0')).toBeUndefined()
    expect(normalizedVoteAmount('-5')).toBeUndefined()
    expect(normalizedVoteAmount('')).toBeUndefined()
    expect(normalizedVoteAmount('abc')).toBeUndefined()
  })

  it('offers the mockup presets', () => {
    expect(VOTE_AMOUNT_PRESETS).toEqual(['10', '100', '500'])
    for (const preset of VOTE_AMOUNT_PRESETS) {
      expect(normalizedVoteAmount(preset)).toBe(preset)
    }
  })
})
