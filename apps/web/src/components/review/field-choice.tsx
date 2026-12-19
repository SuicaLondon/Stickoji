import { PenLine } from 'lucide-react'
import { useId, useRef } from 'react'
import { flushSync } from 'react-dom'
import { hostedDashboard } from '../../dashboard'
import { useI18n } from '../../hooks/app/use-i18n'
import type { AnalysisReview } from '../../hooks/review/use-analysis-review'
import { fieldLabels } from '../../utils/review/field-labels'
import { sourceOf, versionOf, type ReviewField } from '../../utils/review/review-fields'
import { Button } from '../ui/button'
import { FieldValue } from './field-value'
import { FieldEditor } from './field-editor'
import { VersionOption } from './version-option'

// One field of the review: the current value beside the proposed one when they differ, and the
// admin's correction once they start one. Choosing a version never drops a correction; typing
// in it chooses it again, and only Discard drops it, returning focus to Correct.
export function FieldChoice({
  field,
  review,
  moving,
}: {
  field: ReviewField
  review: AnalysisReview
  moving: boolean
}) {
  const { messages, t } = useI18n()
  const r = messages.review
  const headingId = useId()
  const name = useId()
  const correctButton = useRef<HTMLButtonElement>(null)
  const { draft, choose, discard } = review.draft
  const label = messages.inspector[fieldLabels[field]]
  const proposed = review.candidate !== undefined
  const source = sourceOf(draft, field, proposed)
  const corrected = draft.corrections[field] !== undefined
  // A still image has no motion to correct.
  const correctable = !hostedDashboard && (field !== 'motion' || moving)
  let single = r.current
  if (proposed) single = r.bothVersions
  return (
    <div
      role="group"
      aria-labelledby={headingId}
      className="flex flex-col gap-2 border-t border-line pt-3"
    >
      <div className="flex min-h-8 items-center justify-between gap-2">
        <h4 id={headingId} className="text-small font-bold">
          {label}
        </h4>
        {correctable && !corrected && (
          <Button
            ref={correctButton}
            size="sm"
            variant="ghost"
            aria-label={t(r.correctField, { field: label })}
            onClick={() => review.start(field)}
          >
            <PenLine aria-hidden className="size-3.5" />
            {r.correct}
          </Button>
        )}
      </div>
      {review.changed.includes(field) && review.proposal && (
        <div className="grid gap-2 md:grid-cols-2">
          <VersionOption
            name={name}
            label={r.current}
            checked={source === 'current'}
            onSelect={() => choose(field, 'current')}
            aligned={field === 'keywords'}
          >
            <FieldValue
              field={field}
              data={review.current}
              compared={{ other: review.proposal, change: 'removed' }}
            />
          </VersionOption>
          <VersionOption
            name={name}
            label={r.proposal}
            checked={source === 'proposal'}
            onSelect={() => choose(field, 'proposal')}
            aligned={field === 'keywords'}
          >
            <FieldValue
              field={field}
              data={review.proposal}
              compared={{ other: review.current, change: 'added' }}
            />
          </VersionOption>
        </div>
      )}
      {!review.changed.includes(field) && corrected && (
        <VersionOption
          name={name}
          label={single}
          checked={source !== 'correction'}
          onSelect={() => choose(field, versionOf(draft, field, proposed))}
        >
          <FieldValue field={field} data={review.current} />
        </VersionOption>
      )}
      {!review.changed.includes(field) && !corrected && (
        <FieldValue field={field} data={review.current} />
      )}
      {corrected && (
        <div className="flex flex-col gap-2 rounded-control border border-line-strong bg-paper px-3 py-2.5 has-checked:border-cover has-checked:bg-cover-soft">
          <div className="flex items-center justify-between gap-2">
            <label className="flex cursor-pointer items-center gap-2 text-data font-bold text-muted">
              <input
                type="radio"
                name={name}
                checked={source === 'correction'}
                onChange={() => choose(field, 'correction')}
                className="size-4 shrink-0"
              />
              {r.correction}
            </label>
            <Button
              size="sm"
              variant="ghost"
              aria-label={t(r.discardField, { field: label })}
              onClick={() => {
                flushSync(() => discard(field))
                correctButton.current?.focus()
              }}
            >
              {r.discard}
            </Button>
          </div>
          <FieldEditor field={field} review={review} label={t(r.correctionOf, { field: label })} />
        </div>
      )}
    </div>
  )
}
