import { useId, type ReactNode } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import type { AnalysisReview } from '../../hooks/review/use-analysis-review'
import { linesOf, motionOf, type ReviewField } from '../../utils/review/review-fields'
import { keywordsOf } from '../../utils/sticker/keywords'
import { Hint } from '../ui/hint'
import { CharacterCorrection } from './character-correction'
import { KeywordCorrection } from './keyword-correction'
import { TextCorrection } from './text-correction'

type ListField = 'actions' | 'emotions' | 'intent' | 'tags'

const asTyped = (text: string) => text

// The editor for one corrected field, with what the field accepts beneath it. A value the API
// would refuse says why here, before anything is sent; keywords say it under each language.
export function FieldEditor({
  field,
  review,
  label,
}: {
  field: ReviewField
  review: AnalysisReview
  label: string
}) {
  const { messages } = useI18n()
  const r = messages.review
  const hintId = useId()
  const { corrections, subject } = review.draft.draft
  const { correct, typeSubject } = review.draft
  const invalid = review.invalid.includes(field)
  const list = (name: ListField) => (
    <TextCorrection
      initial={(corrections[name] ?? []).join('\n')}
      read={linesOf}
      onChange={(value) => correct(name, value)}
      label={label}
      hintId={hintId}
    />
  )
  const editors: Record<ReviewField, () => ReactNode> = {
    text: () => (
      <TextCorrection
        initial={corrections.text ?? ''}
        read={asTyped}
        onChange={(value) => correct('text', value)}
        label={label}
        lang=""
        rows={2}
      />
    ),
    description: () => (
      <TextCorrection
        initial={corrections.description ?? ''}
        read={asTyped}
        onChange={(value) => correct('description', value)}
        label={label}
        hintId={hintId}
        invalid={invalid}
        lang="en"
      />
    ),
    characters: () => (
      <CharacterCorrection
        value={corrections.characters ?? []}
        onChange={(value) => correct('characters', value)}
        subject={subject}
        onSubject={typeSubject}
        label={label}
        hintId={hintId}
      />
    ),
    actions: () => list('actions'),
    emotions: () => list('emotions'),
    intent: () => list('intent'),
    tags: () => list('tags'),
    motion: () => (
      <TextCorrection
        initial={corrections.motion ?? ''}
        read={motionOf}
        onChange={(value) => correct('motion', value)}
        label={label}
        rows={2}
      />
    ),
    keywords: () => (
      <KeywordCorrection
        value={corrections.keywords ?? keywordsOf(undefined)}
        onChange={(value) => correct('keywords', value)}
        label={label}
        hintId={hintId}
      />
    ),
  }
  const hints: Partial<Record<ReviewField, string>> = {
    characters: r.subjectHint,
    actions: r.onePerLine,
    emotions: r.onePerLine,
    intent: r.onePerLine,
    tags: r.onePerLine,
    keywords: r.keywordHint,
  }
  const problems: Partial<Record<ReviewField, string>> = {
    description: r.descriptionRequired,
    characters: r.subjectRequired,
  }
  let hint = hints[field]
  let tone: 'muted' | 'warn' = 'muted'
  const problem = problems[field]
  if (invalid && problem !== undefined) {
    hint = problem
    tone = 'warn'
  }
  return (
    <div className="flex flex-col gap-1.5">
      {editors[field]()}
      {hint !== undefined && (
        <Hint id={hintId} size="data" tone={tone}>
          {hint}
        </Hint>
      )}
    </div>
  )
}
