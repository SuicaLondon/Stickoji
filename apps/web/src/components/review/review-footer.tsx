import { useI18n } from '../../hooks/app/use-i18n'
import type { AnalysisReview } from '../../hooks/review/use-analysis-review'
import { Button } from '../ui/button'
import { Hint } from '../ui/hint'

// The final choice and what it does. Publishing names the paid embedding, or its reuse when only
// keywords change, and the collections whose search switches; keeping says nothing changes. A
// correction is only saved as a proposal, and says so. Publishing and saving wait while a field is
// invalid or a typed subject is not added. Keeping drops every correction, so it waits for neither.
// All of them wait until corrections typed for an earlier review are used or discarded. On a phone
// the title's close button stands in for "Decide later", which leaves the two decisions room on one
// row.
export function ReviewFooter({ review, close }: { review: AnalysisReview; close: () => void }) {
  const { messages, t } = useI18n()
  const r = messages.review
  const waiting = review.earlier !== undefined
  // Why publishing and saving wait, if they do. An invalid field also says so itself, so the other
  // reasons come before it.
  let problem: string | undefined
  if (review.invalid.length > 0) problem = r.invalid
  if (review.leavesOutSubject) problem = r.subjectNotAdded
  if (waiting) problem = r.earlier.waiting
  let tone: 'muted' | 'warn' = 'muted'
  if (problem !== undefined) tone = 'warn'

  if (review.readOnly) return <Button onClick={close}>{messages.common.close}</Button>
  if (review.phase === 'correct') {
    let note = r.nothingCorrected
    if (review.corrections > 0) note = r.correctSummary
    return (
      <>
        <Hint tone={tone} className="min-w-0 flex-1 basis-64">
          {problem ?? note}
        </Hint>
        <Button variant="ghost" onClick={close}>
          {messages.common.cancel}
        </Button>
        <Button
          variant="primary"
          busy={review.save.isPending}
          busyLabel={messages.common.saving}
          unavailable={review.corrections === 0 || problem !== undefined}
          onClick={review.saveCorrections}
        >
          {r.saveProposal}
        </Button>
      </>
    )
  }

  if (review.phase !== 'review') return <Button onClick={close}>{messages.common.close}</Button>

  const { recommended, publish } = review.plan
  const deciding = review.decide.isPending
  const keeping = deciding && review.decide.variables?.input.action === 'keep'
  // The cost of publishing, and whose search it changes once every collection's members are known.
  const notes = {
    paid: {
      some: r.publishSummary,
      none: r.publishNowhere,
      loading: r.publishChecking,
      failed: r.publishUnknown,
    },
    reuse: {
      some: r.reuseSummary,
      none: r.reuseNowhere,
      loading: r.reuseChecking,
      failed: r.reuseUnknown,
    },
  }
  let cost: keyof typeof notes = 'paid'
  if (review.reuses) cost = 'reuse'
  let note = t(notes[cost][review.reach.state], { collections: review.reach.names })
  // Keeping is recommended when the result matches the current version. An identical proposal
  // can still be published whole, which only records the reanalysis.
  if (recommended === 'keep' && publish === undefined) note = r.keepSummary
  if (recommended === 'keep' && publish !== undefined) note = r.identicalSummary
  if (recommended === 'keep' && publish !== undefined && review.reuses) note = r.identicalReuse
  let keepVariant: 'primary' | 'secondary' = 'secondary'
  let publishVariant: 'primary' | 'secondary' = 'primary'
  // Keeping would drop a typed subject, so it is not recommended while one waits to be added.
  if (recommended === 'keep' && !review.leavesOutSubject) {
    keepVariant = 'primary'
    publishVariant = 'secondary'
  }
  let publishLabel = r.publishCombination
  if (publish?.action === 'accept') publishLabel = r.publishProposal
  return (
    <>
      <Hint tone={tone} className="min-w-0 flex-1 basis-64">
        {problem ?? note}
      </Hint>
      <Button variant="ghost" className="max-sm:hidden" onClick={close}>
        {r.later}
      </Button>
      <Button
        variant={keepVariant}
        busy={keeping}
        busyLabel={r.keeping}
        unavailable={deciding || waiting}
        onClick={review.keep}
      >
        {r.keep}
      </Button>
      {publish !== undefined && (
        <Button
          variant={publishVariant}
          busy={deciding && !keeping}
          busyLabel={r.publishing}
          unavailable={deciding || problem !== undefined}
          onClick={review.publish}
        >
          {publishLabel}
        </Button>
      )}
    </>
  )
}
