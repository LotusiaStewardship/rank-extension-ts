/**
 * Unit: Give form validation state (DEV-559)
 *
 * The rebuilt Give page renders from the pure results in
 * entrypoints/popup/give-form.ts. The v1 semantics are pinned here:
 * a valid Lotus address succeeds once non-empty, an amount succeeds
 * when positive and within the spendable balance with at most six
 * decimal places (longer fractions truncate, never round), and an
 * empty field carries no status.
 */

import { describe, it, expect } from 'vitest'
import {
  evaluateGiveAddress,
  evaluateGiveAmount,
} from '@/entrypoints/popup/give-form'

const alwaysValid = () => true
const alwaysInvalid = () => false

describe('evaluateGiveAddress', () => {
  it('succeeds for a valid address', () => {
    expect(evaluateGiveAddress('lotusia1address', alwaysValid)).toBe('success')
  })

  it('errors for a non-empty invalid address', () => {
    expect(evaluateGiveAddress('not-an-address', alwaysInvalid)).toBe('error')
  })

  it('an empty field carries no status', () => {
    expect(evaluateGiveAddress('', alwaysInvalid)).toBeUndefined()
  })
})

describe('evaluateGiveAmount', () => {
  const SPENDABLE = '5000000000' // 5000 XPI in satoshis

  it('succeeds for a positive amount within the spendable balance', () => {
    expect(evaluateGiveAmount('100', SPENDABLE)).toEqual({
      status: 'success',
      value: '100',
    })
  })

  it('succeeds at the exact spendable balance', () => {
    expect(evaluateGiveAmount('5000', SPENDABLE).status).toBe('success')
  })

  it('errors above the spendable balance', () => {
    expect(evaluateGiveAmount('5000.000001', SPENDABLE)).toEqual({
      status: 'error',
      value: '5000.000001',
    })
  })

  it('errors for zero and negative amounts', () => {
    expect(evaluateGiveAmount('0', SPENDABLE).status).toBe('error')
    expect(evaluateGiveAmount('-5', SPENDABLE).status).toBe('error')
  })

  it('errors for non-numeric input', () => {
    expect(evaluateGiveAmount('abc', SPENDABLE).status).toBe('error')
  })

  it('truncates a fraction beyond six decimals without rounding', () => {
    expect(evaluateGiveAmount('1.123456789', SPENDABLE)).toEqual({
      status: 'success',
      value: '1.123456',
    })
  })

  it('accepts a fraction at exactly six decimals', () => {
    expect(evaluateGiveAmount('1.123456', SPENDABLE).status).toBe('success')
  })

  it('an empty field carries no status', () => {
    expect(evaluateGiveAmount('', SPENDABLE)).toEqual({
      status: undefined,
      value: '',
    })
  })
})
