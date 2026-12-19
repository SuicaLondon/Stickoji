import { useI18n } from '../../hooks/app/use-i18n'
import { formatList } from '../../utils/i18n/format'
import { fieldLabels } from '../../utils/review/field-labels'
import type { ReviewField } from '../../utils/review/review-fields'

// The fields a result takes from the proposal and the ones the admin corrected, one line each.
export function ChoiceSummary({
  taken,
  corrected,
}: {
  taken: readonly ReviewField[]
  corrected: readonly ReviewField[]
}) {
  const { messages, locale, t } = useI18n()
  const r = messages.review
  const names = (fields: readonly ReviewField[]) =>
    formatList(
      fields.map((field) => messages.inspector[fieldLabels[field]]),
      locale,
    )
  return (
    <>
      {taken.length > 0 && <p>{t(r.fromProposal, { fields: names(taken) })}</p>}
      {corrected.length > 0 && <p>{t(r.corrected, { fields: names(corrected) })}</p>}
    </>
  )
}
