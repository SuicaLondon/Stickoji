import { hostedDashboard } from '../../dashboard'
import { useI18n } from '../../hooks/app/use-i18n'
import type { AnalysisReview } from '../../hooks/review/use-analysis-review'
import { isManual, modelOf } from '../../utils/review/version-source'
import { ToggleChip } from '../ui/toggle-chip'
import { VersionHeading } from './version-heading'

// The versions above the fields, in the same columns as their values. With a proposal, each
// can be chosen for every field at once, and its chip shows when every changed field uses it.
export function ReviewLegend({ review }: { review: AnalysisReview }) {
  const { messages, t } = useI18n()
  const r = messages.review
  const { base, review: proposal } = review
  if (base === undefined) return null
  const whole = !hostedDashboard && proposal !== undefined && review.changed.length > 0
  const current = (
    <VersionHeading
      label={r.current}
      source={t(messages.inspector.revision, { n: review.baseNumber })}
      time={base.created_at}
      model={modelOf(base.model, base.prompt_version)}
      action={
        whole && (
          <ToggleChip
            pressed={review.isWhole('current')}
            label={r.useAllCurrent}
            onClick={() => review.draft.chooseAll('current')}
          >
            {r.useAll}
          </ToggleChip>
        )
      }
    />
  )
  if (proposal === undefined) return current
  let source = r.reanalysis
  if (isManual(proposal.model)) source = r.manual
  return (
    <div className="grid gap-2 md:grid-cols-2">
      {current}
      <VersionHeading
        label={r.proposal}
        source={source}
        time={proposal.createdAt}
        model={modelOf(proposal.model, proposal.promptVersion)}
        action={
          whole && (
            <ToggleChip
              pressed={review.isWhole('proposal')}
              label={r.useAllProposal}
              onClick={() => review.draft.chooseAll('proposal')}
            >
              {r.useAll}
            </ToggleChip>
          )
        }
      />
    </div>
  )
}
