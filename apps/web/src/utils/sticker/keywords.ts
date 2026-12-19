import type { Analysis } from '../../types/api'
import type { Locale } from '../i18n/locale'

export type Keywords = NonNullable<Analysis['keywords']>

// Search keywords come in four languages, in this order.
export const keywordLanguages = [
  'en',
  'zh-TW',
  'zh-CN',
  'ja',
] as const satisfies readonly (keyof Keywords)[]
export type KeywordLanguage = (typeof keywordLanguages)[number]

// Each language is named in its own script, so the name reads the same in either interface
// language.
export const keywordNames: Record<KeywordLanguage, string> = {
  en: 'English',
  'zh-TW': '繁體中文',
  'zh-CN': '简体中文',
  ja: '日本語',
}

// The interface language comes first; the others keep their usual order.
export const keywordOrder = (locale: Locale): KeywordLanguage[] => [
  locale,
  ...keywordLanguages.filter((language) => language !== locale),
]

// The API keeps at most twelve terms in each language, each at most 64 characters long.
export const keywordLimit = 12
export const keywordLength = 64

// Revisions from before multilingual search have no keywords, which reads as none in every
// language. The languages always come in the same order.
export function keywordsOf(keywords: Keywords | undefined): Keywords {
  return {
    en: keywords?.en ?? [],
    'zh-TW': keywords?.['zh-TW'] ?? [],
    'zh-CN': keywords?.['zh-CN'] ?? [],
    ja: keywords?.ja ?? [],
  }
}

export const hasKeywords = (keywords: Keywords) =>
  keywordLanguages.some((language) => keywords[language].length > 0)

// A term as the API stores it: Unicode-normalized and trimmed, with single spaces.
export const normalizeKeyword = (term: string) =>
  term.normalize('NFKC').trim().replace(/\s+/gu, ' ')

// Terms typed one per line, as the API will store them. Blank lines are left out; a repeated
// term stays, so the editor can point it out.
export const keywordLines = (text: string) =>
  text
    .split('\n')
    .map(normalizeKeyword)
    .filter((term) => term !== '')

export type KeywordProblem =
  | { kind: 'count'; extra: number }
  | { kind: 'length'; term: string }
  | { kind: 'repeat'; term: string }

// What the API would refuse in one language: more than twelve terms, a term longer than 64
// characters, or the same term twice.
export function keywordProblems(terms: string[]): KeywordProblem[] {
  const problems: KeywordProblem[] = []
  if (terms.length > keywordLimit)
    problems.push({ kind: 'count', extra: terms.length - keywordLimit })
  const seen = new Set<string>()
  const repeated = new Set<string>()
  for (const term of terms) {
    if (seen.has(term)) repeated.add(term)
    else if (term.length > keywordLength) problems.push({ kind: 'length', term })
    seen.add(term)
  }
  for (const term of repeated) problems.push({ kind: 'repeat', term })
  return problems
}

export const validKeywords = (keywords: Keywords | null) =>
  keywords === null ||
  keywordLanguages.every((language) => keywordProblems(keywords[language]).length === 0)

// Two sets of keywords match when every language has the same terms, in any order. Missing
// keywords match only missing keywords, never an empty list in every language.
export function sameKeywords(a: Keywords | null, b: Keywords | null) {
  if (a === null || b === null) return a === b
  return keywordLanguages.every((language) => {
    const terms = new Set(a[language])
    const others = new Set(b[language])
    return terms.size === others.size && [...others].every((term) => terms.has(term))
  })
}
