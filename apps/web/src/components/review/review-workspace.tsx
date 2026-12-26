import { useState } from 'react'
import { useErrorMessage } from '../../hooks/app/use-error-message'
import { useI18n } from '../../hooks/app/use-i18n'
import type { AnalysisReview } from '../../hooks/review/use-analysis-review'
import type { Sticker } from '../../types/api'
import { FilterChips } from '../ui/filter-chips'
import { Notice } from '../ui/notice'
import { RetryNotice } from '../ui/retry-notice'
import { FieldChoice } from './field-choice'
import { FieldComparison } from './field-comparison'
import { FieldGroups, type FieldGroup } from './field-groups'
import { KeptFacts } from './kept-facts'
import { ResultPreview } from './result-preview'
import { ReviewLegend } from './review-legend'

type View = 'compare' | 'result'

// The fields to choose from, changed ones first, or the result they add up to. Both views stay
// mounted, so switching between them keeps every correction as typed.
export function ReviewWorkspace({ review, sticker }: { review: AnalysisReview; sticker: Sticker }) {
  const { messages } = useI18n()
  const errorMessage = useErrorMessage()
  const r = messages.review
  const [view, setView] = useState<View>('compare')
  const error = review.decide.error ?? review.save.error
  const proposed = review.candidate !== undefined
  let groups: FieldGroup[] = [
    { title: r.changed, fields: review.changed },
    { title: r.same, fields: review.unchanged },
  ]
  if (!proposed) groups = [{ title: r.generated, fields: review.unchanged }]
  if (!review.editable)
    return (
      <>
        <ReviewLegend review={review} />
        <FieldGroups
          groups={groups}
          renderField={(field) => (
            <FieldComparison
              key={field}
              field={field}
              before={review.current}
              after={review.proposal ?? review.current}
              changed={review.changed.includes(field)}
              labels={[r.current, r.proposal]}
            />
          )}
        />
        <KeptFacts sticker={sticker} />
      </>
    )
  return (
    <>
      {review.stale && <Notice tone="warn">{r.stale}</Notice>}
      {error && !review.stale && <Notice tone="danger">{errorMessage(error)}</Notice>}
      {proposed && review.save.isSuccess && <Notice tone="ok">{r.saved}</Notice>}
      {proposed && review.changed.length === 0 && <Notice>{r.identical}</Notice>}
      {!proposed && <Notice>{r.noProposal}</Notice>}
      {proposed && review.reach.retry && (
        <RetryNotice query={review.reach.retry}>{r.membershipFailed}</RetryNotice>
      )}
      <FilterChips<View>
        label={r.view}
        options={[
          { id: 'compare', label: r.viewCompare },
          { id: 'result', label: r.viewResult },
        ]}
        value={view}
        onChange={setView}
      />
      {/* A correction typed after the decision left would not be part of it. */}
      <div
        hidden={view !== 'compare'}
        inert={review.decide.isPending}
        className="flex flex-col gap-5"
      >
        <ReviewLegend review={review} />
        <FieldGroups
          groups={groups}
          renderField={(field) => (
            <FieldChoice key={field} field={field} review={review} moving={sticker.moving} />
          )}
        />
      </div>
      <div hidden={view !== 'result'}>
        <ResultPreview review={review} />
      </div>
      <KeptFacts sticker={sticker} />
    </>
  )
}
