import { useId } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import { cn } from '../../utils/shared/cn'
import {
  keywordLimit,
  keywordLines,
  keywordNames,
  keywordProblems,
  type KeywordLanguage,
  type KeywordProblem,
} from '../../utils/sticker/keywords'
import { TextCorrection } from './text-correction'

// A term short enough to quote in a message.
function excerpt(term: string) {
  const characters = Array.from(term)
  if (characters.length <= 24) return term
  return `${characters.slice(0, 24).join('')}…`
}

// One language's corrected keywords, one per line, counted against the API's limit. The box
// grows with its terms, and anything the API would refuse is named right beneath it.
export function KeywordInput({
  language,
  terms,
  onChange,
  label,
  hintId,
  autoFocus,
}: {
  language: KeywordLanguage
  terms: string[]
  onChange: (terms: string[]) => void
  label: string
  hintId: string
  autoFocus: boolean
}) {
  const { messages, t } = useI18n()
  const r = messages.review
  const problemId = useId()
  const problems = keywordProblems(terms)
  const messageOf = (problem: KeywordProblem) => {
    if (problem.kind === 'count') return t(r.keywordCount, { extra: problem.extra })
    if (problem.kind === 'length') return t(r.keywordLength, { term: excerpt(problem.term) })
    return t(r.keywordRepeat, { term: problem.term })
  }
  let describedBy = hintId
  if (problems.length > 0) describedBy = `${hintId} ${problemId}`
  return (
    <div className="flex flex-col gap-1">
      <div aria-hidden className="flex items-baseline justify-between gap-2 text-data">
        <span lang={language} className="font-bold text-muted">
          {keywordNames[language]}
        </span>
        <span
          className={cn(
            'text-faint tabular-nums',
            terms.length > keywordLimit && 'font-bold text-warn',
          )}
        >
          {terms.length}/{keywordLimit}
        </span>
      </div>
      <TextCorrection
        initial={terms.join('\n')}
        read={keywordLines}
        onChange={onChange}
        label={label}
        hintId={describedBy}
        invalid={problems.length > 0}
        lang={language}
        rows={Math.min(keywordLimit + 1, Math.max(3, terms.length + 1))}
        autoFocus={autoFocus}
      />
      {problems.length > 0 && (
        <ul id={problemId} className="text-data text-warn">
          {problems.map((problem, index) => (
            <li key={index}>{messageOf(problem)}</li>
          ))}
        </ul>
      )}
    </div>
  )
}
