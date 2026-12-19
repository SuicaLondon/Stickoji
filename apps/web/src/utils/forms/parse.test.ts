import { expect, it } from 'vitest'
import { microsToDollarText, parseInteger, parseMicros, parseNumber } from './parse'

it('reads numbers and rejects empty or non-numeric text', () => {
  expect(parseNumber(' 2.5 ')).toBe(2.5)
  expect(parseNumber('')).toBeNull()
  expect(parseNumber('   ')).toBeNull()
  expect(parseNumber('abc')).toBeNull()
  expect(parseNumber('Infinity')).toBeNull()
})

it('accepts only whole numbers inside the range', () => {
  expect(parseInteger('5', 1, 50)).toBe(5)
  expect(parseInteger('0', 1, 50)).toBeNull()
  expect(parseInteger('51', 1, 50)).toBeNull()
  expect(parseInteger('2.5', 1, 50)).toBeNull()
})

it('turns dollars into whole microdollars within the limit', () => {
  expect(parseMicros('0.000001')).toBe(1)
  expect(parseMicros('12.5')).toBe(12_500_000)
  expect(parseMicros('0.1234567')).toBe(123_457)
  expect(parseMicros('-1')).toBeNull()
  expect(parseMicros('2148', 2147)).toBeNull()
  expect(microsToDollarText(12_500_000)).toBe('12.5')
})
