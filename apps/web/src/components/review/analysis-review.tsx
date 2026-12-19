import { hostedDashboard } from '../../dashboard'
import { useI18n } from '../../hooks/app/use-i18n'
import { useAnalysisReview } from '../../hooks/review/use-analysis-review'
import type { Job, Sticker } from '../../types/api'
import { SheetDialog } from '../ui/sheet-dialog'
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
  if (!hostedDashboard && review.phase === 'correct') title = r.correctTitle
  return (
    <SheetDialog
      title={title}
      width="xl"
      onClose={onClose}
      footer={(close) => <ReviewFooter review={review} close={close} />}
    >
      <ReviewLayout sticker={sticker}>
        <ReviewBody review={review} sticker={sticker} job={job} />
      </ReviewLayout>
    </SheetDialog>
  )
}
