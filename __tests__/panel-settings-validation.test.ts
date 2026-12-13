/**
 * Unit: the panel's form validation (DEV-631).
 *
 * The Curation page's vote amount, rank threshold, and ratio rules, and
 * the Settings page's restore rule. The restore rule is the gate behind
 * the disabled Restore action: a BIP39 mnemonic within the supported word
 * count, trimmed of the whitespace a paste carries.
 */

import { describe, it, expect } from 'vitest'
import {
  isValidVoteAmountXPI,
  isValidThresholdXPI,
  isValidRatioPercent,
  isRestorableSeedPhrase,
} from '@/components/settings/panel-validation'
import { CHARACTERIZATION_MNEMONIC } from './helpers/wallet-fixture'

describe('isValidVoteAmountXPI', () => {
  it('accepts 1 XPI and above', () => {
    expect(isValidVoteAmountXPI('1')).toBe(true)
    expect(isValidVoteAmountXPI('100')).toBe(true)
    expect(isValidVoteAmountXPI('2.5')).toBe(true)
  })

  it('rejects below 1, non-numbers, and empty fields', () => {
    expect(isValidVoteAmountXPI('0')).toBe(false)
    expect(isValidVoteAmountXPI('-5')).toBe(false)
    expect(isValidVoteAmountXPI('abc')).toBe(false)
    expect(isValidVoteAmountXPI('')).toBe(false)
    expect(isValidVoteAmountXPI('Infinity')).toBe(false)
  })
})

describe('isValidThresholdXPI', () => {
  it('accepts the signed default and any finite figure', () => {
    expect(isValidThresholdXPI('-5000')).toBe(true)
    expect(isValidThresholdXPI('300')).toBe(true)
    expect(isValidThresholdXPI('0')).toBe(true)
  })

  it('rejects non-numbers and empty fields', () => {
    expect(isValidThresholdXPI('low')).toBe(false)
    expect(isValidThresholdXPI('  ')).toBe(false)
    expect(isValidThresholdXPI('NaN')).toBe(false)
  })
})

describe('isValidRatioPercent', () => {
  it('accepts whole percents from 0 to 100', () => {
    expect(isValidRatioPercent('0')).toBe(true)
    expect(isValidRatioPercent('50')).toBe(true)
    expect(isValidRatioPercent('100')).toBe(true)
  })

  it('rejects out-of-range, fractional, and non-numeric input', () => {
    expect(isValidRatioPercent('101')).toBe(false)
    expect(isValidRatioPercent('-1')).toBe(false)
    expect(isValidRatioPercent('50.5')).toBe(false)
    expect(isValidRatioPercent('')).toBe(false)
  })
})

describe('isRestorableSeedPhrase', () => {
  it('accepts a valid BIP39 mnemonic within the word bounds', () => {
    expect(isRestorableSeedPhrase(CHARACTERIZATION_MNEMONIC)).toBe(true)
  })

  it('accepts a valid phrase surrounded by pasted whitespace', () => {
    expect(isRestorableSeedPhrase(`  ${CHARACTERIZATION_MNEMONIC}  `)).toBe(true)
  })

  it('rejects a bad checksum', () => {
    const badChecksum = CHARACTERIZATION_MNEMONIC.replace('about', 'abandon')
    expect(isRestorableSeedPhrase(badChecksum)).toBe(false)
  })

  it('rejects word counts outside the supported bounds', () => {
    expect(isRestorableSeedPhrase('abandon abandon abandon')).toBe(false)
    expect(
      isRestorableSeedPhrase(`${CHARACTERIZATION_MNEMONIC} extra words here`),
    ).toBe(false)
  })

  it('rejects an empty field', () => {
    expect(isRestorableSeedPhrase('')).toBe(false)
    expect(isRestorableSeedPhrase('   ')).toBe(false)
  })
})
