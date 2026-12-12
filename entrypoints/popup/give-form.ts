/**
 * Pure validation state for the Give form (DEV-559).
 *
 * The rebuilt Give page renders from these results; the module keeps no
 * state of its own so the rules stay unit testable outside the browser.
 * The semantics are the v1 ones: a valid Lotus address turns the field
 * green once it is non-empty, an amount is valid when it is a positive
 * number within the spendable balance with at most
 * WALLET_LOTUS_DECIMAL_PRECISION decimal places (longer fractions are
 * truncated, never rounded), and an empty field carries no status at all.
 */
import { WALLET_LOTUS_DECIMAL_PRECISION } from '@/utils/constants'
import { toLotusUnits } from '@/utils/functions'

/** Tri-state validation status for a form field; `undefined` means untouched */
export type FieldStatus = 'success' | 'error' | undefined

/**
 * Validate the recipient address
 * @param address - The address as typed by the user
 * @param isValidAddress - Address validator, injected so tests can run without bitcore
 * @returns `'success'` for a valid address, `'error'` for a non-empty invalid one, `undefined` when empty
 */
export const evaluateGiveAddress = (
  address: string,
  isValidAddress: (candidate: string) => boolean,
): FieldStatus => {
  if (isValidAddress(address)) {
    return 'success'
  }
  return address.length > 0 ? 'error' : undefined
}

/**
 * Validate the amount to give, truncating overlong fractions
 * @param raw - The amount as typed by the user
 * @param spendableSats - The spendable balance in satoshis
 * @returns The (possibly truncated) amount and its validation status
 */
export const evaluateGiveAmount = (
  raw: string,
  spendableSats: string,
): { status: FieldStatus; value: string } => {
  let value = raw
  if (value.includes('.')) {
    const [int, float] = value.split('.')
    // `float` is defined: the `includes('.')` guard means `split('.')` returned two parts
    if (float!.length > WALLET_LOTUS_DECIMAL_PRECISION) {
      value = `${int}.${float!.slice(0, WALLET_LOTUS_DECIMAL_PRECISION)}`
    }
  }
  const amount = Number(value)
  const spendable = toLotusUnits(spendableSats)
  const status: FieldStatus =
    amount > 0 && amount <= spendable && value.length > 0
      ? 'success'
      : value.length > 0
        ? 'error'
        : undefined
  return { status, value }
}
