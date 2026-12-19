import { expect, it } from 'vitest'
import { formatList, formatMicros, formatMs, formatNumber } from './format'

it('shows unknown values as a word, never as zero', () => {
  expect(formatMicros(null, 'en', 'Unknown')).toBe('Unknown')
  expect(formatNumber(undefined, 'en', 'Unknown')).toBe('Unknown')
  expect(formatMs(null, 'en', 'Unknown')).toBe('Unknown')
  expect(formatMicros(0, 'en', 'Unknown')).toBe('$0.00')
})

it('keeps six decimals for sub-cent charges', () => {
  expect(formatMicros(4800, 'en', 'Unknown')).toBe('$0.004800')
  expect(formatMicros(1_234_567, 'en', 'Unknown')).toBe('$1.23')
})

it('rounds durations to milliseconds and switches to seconds at one second', () => {
  expect(formatMs(12.6, 'en', 'Unknown')).toBe('13 ms')
  expect(formatMs(1530, 'en', 'Unknown')).toBe('1.5 s')
})

it('joins names the way each interface language lists them', () => {
  expect(formatList(['Description', 'Vector', 'Agent'], 'en')).toBe(
    'Description, Vector, and Agent',
  )
  expect(formatList(['描述', '向量'], 'zh-TW')).toBe('描述和向量')
})
