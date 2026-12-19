import { expect, it } from 'vitest'
import {
  keywordLines,
  keywordOrder,
  keywordProblems,
  keywordsOf,
  normalizeKeyword,
  sameKeywords,
  validKeywords,
} from './keywords'

it('puts the interface language first and keeps the rest in order', () => {
  expect(keywordOrder('en')).toEqual(['en', 'zh-TW', 'zh-CN', 'ja'])
  expect(keywordOrder('zh-TW')).toEqual(['zh-TW', 'en', 'zh-CN', 'ja'])
})

it('reads typed terms as the API stores them', () => {
  expect(normalizeKeyword('  doing　  nothing ')).toBe('doing nothing')
  expect(normalizeKeyword('ＡＢＣ')).toBe('ABC')
  expect(keywordLines('lazy\n\n  躺平 \r\nだらだら\n')).toEqual(['lazy', '躺平', 'だらだら'])
})

it('names what the API would refuse in one language', () => {
  expect(keywordProblems(['lazy', 'nap'])).toEqual([])
  const thirteen = Array.from({ length: 13 }, (_, index) => `term ${index}`)
  expect(keywordProblems(thirteen)).toEqual([{ kind: 'count', extra: 1 }])
  expect(keywordProblems(Array.from({ length: 12 }, (_, index) => `${index}`))).toEqual([])
  const long = 'a'.repeat(65)
  expect(keywordProblems(['a'.repeat(64)])).toEqual([])
  expect(keywordProblems([long, long, '躺平', '躺平'])).toEqual([
    { kind: 'length', term: long },
    { kind: 'repeat', term: long },
    { kind: 'repeat', term: '躺平' },
  ])
  expect(validKeywords({ ...keywordsOf(undefined), ja: ['ごろごろ', 'ごろごろ'] })).toBe(false)
  expect(validKeywords(keywordsOf(undefined))).toBe(true)
})

it('compares keywords by value, in any order', () => {
  const lazy = { ...keywordsOf(undefined), en: ['lazy', 'lounging'], 'zh-TW': ['耍廢'] }
  expect(sameKeywords(lazy, { ...lazy, en: ['lounging', 'lazy'] })).toBe(true)
  expect(sameKeywords(lazy, { ...lazy, en: ['lazy'] })).toBe(false)
  expect(sameKeywords(lazy, { ...lazy, 'zh-TW': ['躺平'] })).toBe(false)
  expect(sameKeywords(keywordsOf(undefined), keywordsOf({ ...lazy, en: [], 'zh-TW': [] }))).toBe(
    true,
  )
})
