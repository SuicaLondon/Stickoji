import { expect, it } from 'vitest'
import { detectLocale, interpolate } from './locale'

it('selects Traditional Chinese from Taiwan, Hong Kong and Hant tags', () => {
  for (const tag of ['zh-TW', 'zh-HK', 'zh-Hant', 'zh-Hant-TW'])
    expect(detectLocale([tag])).toBe('zh-TW')
})

it('falls back to English for unsupported languages, including Simplified Chinese', () => {
  expect(detectLocale(['fr-FR', 'de'])).toBe('en')
  expect(detectLocale(['zh-CN'])).toBe('en')
  expect(detectLocale([])).toBe('en')
})

it('honors the first supported preference', () => {
  expect(detectLocale(['ja-JP', 'zh-TW', 'en-US'])).toBe('zh-TW')
  expect(detectLocale(['en-GB', 'zh-TW'])).toBe('en')
})

it('chooses singular or plural forms by count', () => {
  expect(interpolate('{count} sticker|{count} stickers', { count: 1 })).toBe('1 sticker')
  expect(interpolate('{count} sticker|{count} stickers', { count: 3 })).toBe('3 stickers')
})

it('fills placeholders and keeps unknown ones', () => {
  expect(interpolate('{count} of {limit} {x}', { count: 2, limit: 5 })).toBe('2 of 5 {x}')
})
