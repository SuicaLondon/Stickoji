import { useI18n } from '../../hooks/app/use-i18n'
import { cn } from '../../utils/shared/cn'
import type { KeywordLanguage } from '../../utils/sticker/keywords'
import { EmptyValue } from '../ui/empty-value'
import { KeywordChangeMark, type KeywordChange } from './keyword-change'

// The same language in the version this one is compared with, and what a term only this one
// has means.
export type KeywordContrast = { against: string[]; change: KeywordChange }

const wide = /[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/u

// A short phrase such as "striped tail" stays on one line; a long one wraps like prose. Wide
// characters count twice, so a phrase kept whole still fits a phone's column.
function wrapOf(term: string) {
  const characters = Array.from(term)
  const width = characters.length + characters.filter((character) => wide.test(character)).length
  return cn(width <= 24 && 'whitespace-nowrap')
}

// One language's terms as a quiet run of text rather than chips. A short term stays on one line
// where it fits, and a long phrase wraps like prose. Compared with another version, the terms
// both share step back and the rest are marked.
export function KeywordTerms({
  terms,
  language,
  contrast,
}: {
  terms: string[]
  language: KeywordLanguage
  contrast?: KeywordContrast
}) {
  const { messages } = useI18n()
  if (terms.length === 0) return <EmptyValue>{messages.common.none}</EmptyValue>
  const shared = new Set(contrast?.against)
  return (
    <ul className="break-keep">
      {terms.map((term, index) => (
        <li key={index} className="inline">
          {index > 0 && (
            <span aria-hidden className="text-faint">
              {'\u00a0· '}
            </span>
          )}
          {contrast === undefined && (
            <span lang={language} className={wrapOf(term)}>
              {term}
            </span>
          )}
          {contrast !== undefined && shared.has(term) && (
            <span lang={language} className={cn('text-muted', wrapOf(term))}>
              {term}
            </span>
          )}
          {contrast !== undefined && !shared.has(term) && (
            <KeywordChangeMark
              term={term}
              language={language}
              change={contrast.change}
              className={wrapOf(term)}
            />
          )}
        </li>
      ))}
    </ul>
  )
}
