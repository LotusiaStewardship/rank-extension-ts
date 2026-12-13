/**
 * Pure validation for the panel's Curation and Settings forms (DEV-631).
 *
 * The panel pages render from these results; the module keeps no state of
 * its own so the rules stay unit testable outside the browser. The restore
 * rule matches the popup's Settings rule: a BIP39 mnemonic the wallet
 * module accepts, within the supported word count, after trimming the
 * whitespace a pasted phrase usually carries.
 */
import { WALLET_BIP39_MIN_WORDS, WALLET_BIP39_MAX_WORDS } from '@/utils/constants'
import { WalletBuilder } from '@/entrypoints/background/modules/wallet'

/**
 * Validate a vote amount in XPI: a positive number of at least 1.
 * @param raw - The amount as typed by the user
 * @returns {boolean} True when the amount can be burned per vote
 */
export function isValidVoteAmountXPI(raw: string): boolean {
  const amount = Number(raw)
  return raw.length > 0 && Number.isFinite(amount) && amount >= 1
}

/**
 * Validate a rank threshold in XPI. The sign is meaningful (a negative
 * threshold hides creators ranked below it), so any finite number is
 * accepted and the field keeps the sign the user typed.
 * @param raw - The threshold as typed by the user
 * @returns {boolean} True when the threshold is a finite number
 */
export function isValidThresholdXPI(raw: string): boolean {
  const threshold = Number(raw)
  return raw.trim().length > 0 && Number.isFinite(threshold)
}

/**
 * Validate a positive vote ratio in percentage points.
 * @param raw - The ratio as typed by the user, without the percent sign
 * @returns {boolean} True when the ratio is a whole number from 0 to 100
 */
export function isValidRatioPercent(raw: string): boolean {
  const ratio = Number(raw)
  return raw.trim().length > 0 && Number.isInteger(ratio) && ratio >= 0 && ratio <= 100
}

/**
 * Validate a seed phrase the wallet can restore from: a BIP39 mnemonic
 * within the supported word count. A phrase the wallet module rejects
 * (bad checksum, unknown word) fails here, which is what keeps the
 * restore action disabled until the phrase validates.
 * @param raw - The phrase as typed or pasted by the user
 * @returns {boolean} True when the phrase can rebuild the wallet
 */
export function isRestorableSeedPhrase(raw: string): boolean {
  const phrase = raw.trim()
  const wordCount = phrase.length > 0 ? phrase.split(/\s+/).length : 0
  if (wordCount < WALLET_BIP39_MIN_WORDS || wordCount > WALLET_BIP39_MAX_WORDS) {
    return false
  }
  try {
    return WalletBuilder.isValidSeedPhrase(phrase)
  } catch (e) {
    console.warn('isRestorableSeedPhrase: validation failed:', e)
    return false
  }
}
