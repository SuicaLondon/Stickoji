import { useI18n } from '../../hooks/app/use-i18n'
import { useAnalysisReview } from '../../hooks/review/use-analysis-review'
import type { Job, Sticker } from '../../types/api'
import { SheetDialog } from '../ui/sheet-dialog'
import { EarlierCorrections } from './earlier-corrections'
import { ReviewBody } from './review-body'
import { ReviewFooter } from './review-footer'
import { ReviewLayout } from './review-layout'

// Compares a sticker's current analysis with the proposal waiting for review, beside its
// artwork, and publishes the admin's choice. Without a proposal it corrects the current
// version, which saves a proposal to review. Nothing publishes in the background.
export function AnalysisReview({
  sticker,
  job,
  onClose,
}: {
  sticker: Sticker
  job: Job | undefined
  onClose: () => void
}) {
  const { messages } = useI18n()
  const r = messages.review
  const review = useAnalysisReview(sticker, job)
  let title = r.reviewTitle
  if (!review.readOnly && review.phase === 'correct') title = r.correctTitle
  return (
    <SheetDialog
      title={title}
      width="xl"
      unsaved={review.unsaved}
      onClose={onClose}
      footer={(close) => (
        // Another proposal gets its own buttons, so a key meant for the last one decides nothing.
        <ReviewFooter key={review.review?.reviewId} review={review} close={close} />
      )}
    >
      <ReviewLayout sticker={sticker}>
        <EarlierCorrections review={review} />
        <ReviewBody review={review} sticker={sticker} job={job} />
      </ReviewLayout>
    </SheetDialog>
  )
}
