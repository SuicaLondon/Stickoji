import { useI18n } from '../../hooks/app/use-i18n'
import { cn } from '../../utils/shared/cn'
import {
  hasKeywords,
  keywordNames,
  keywordOrder,
  keywordsOf,
  type Keywords,
} from '../../utils/sticker/keywords'
import { EmptyValue } from '../ui/empty-value'
import type { KeywordChange } from './keyword-change'
import { KeywordTerms } from './keyword-terms'

// The version these keywords are compared with, and what a term only these have means.
export type KeywordDiff = { against: Keywords; change: KeywordChange }

// Search keywords as a short table: every language named in its own script, the interface
// language first. A revision from before multilingual keywords says so, and one whose lists are
// all empty has none. Aligned, the four rows share the rows of the version beside them.
export function KeywordList({
  keywords,
  diff,
  aligned = false,
  className,
}: {
  keywords: Keywords | undefined
  diff?: KeywordDiff
  aligned?: boolean
  className?: string
}) {
  const { messages, locale } = useI18n()
  if (keywords === undefined) return <EmptyValue>{messages.inspector.keywordsMissing}</EmptyValue>
  const all = keywordsOf(keywords)
  if (!hasKeywords(all)) return <EmptyValue>{messages.common.none}</EmptyValue>
  return (
    <dl
      className={cn(
        'flex flex-col gap-2 text-small',
        aligned && 'md:row-span-4 md:grid md:grid-rows-subgrid',
        className,
      )}
    >
      {keywordOrder(locale).map((language) => {
        let contrast
        if (diff !== undefined) contrast = { against: diff.against[language], change: diff.change }
        return (
          <div key={language} className="flex items-baseline gap-3">
            <dt lang={language} className="w-14 shrink-0 text-data font-bold text-muted">
              {keywordNames[language]}
            </dt>
            <dd className="min-w-0 flex-1 break-words">
              <KeywordTerms terms={all[language]} language={language} contrast={contrast} />
            </dd>
          </div>
        )
      })}
    </dl>
  )
}
