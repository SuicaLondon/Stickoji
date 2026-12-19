import { useI18n } from '../../hooks/app/use-i18n'
import type { AnalysisReview } from '../../hooks/review/use-analysis-review'
import { AnalysisFields } from '../inspector/analysis-fields'
import { Hint } from '../ui/hint'
import { ChoiceSummary } from './choice-summary'

// The analysis the choices add up to, shown as the inspector will show it once published, with
// the fields taken from the proposal and the ones corrected named above it.
export function ResultPreview({ review }: { review: AnalysisReview }) {
  const { messages } = useI18n()
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5 text-small">
        <Hint>{messages.review.resultHint}</Hint>
        <ChoiceSummary taken={review.taken} corrected={review.corrected} />
      </div>
      <AnalysisFields data={review.preview} />
    </div>
  )
}
