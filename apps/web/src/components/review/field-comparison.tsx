import { useId } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import type { Analysis } from '../../types/api'
import { fieldLabels } from '../../utils/review/field-labels'
import type { ReviewField } from '../../utils/review/review-fields'
import { FieldValue } from './field-value'
import { VersionBox } from './version-box'

// One field of two published revisions, read-only: both values side by side when they differ,
// and the shared value once when they do not.
export function FieldComparison({
  field,
  before,
  after,
  changed,
  labels,
}: {
  field: ReviewField
  before: Analysis
  after: Analysis
  changed: boolean
  labels: [string, string]
}) {
  const { messages } = useI18n()
  const headingId = useId()
  return (
    <div
      role="group"
      aria-labelledby={headingId}
      className="flex flex-col gap-2 border-t border-line pt-3"
    >
      <h4 id={headingId} className="text-small font-bold">
        {messages.inspector[fieldLabels[field]]}
      </h4>
      {changed && (
        <div className="grid gap-2 md:grid-cols-2">
          <VersionBox label={labels[0]} aligned={field === 'keywords'}>
            <FieldValue
              field={field}
              data={before}
              compared={{ other: after, change: 'removed' }}
            />
          </VersionBox>
          <VersionBox label={labels[1]} aligned={field === 'keywords'}>
            <FieldValue field={field} data={after} compared={{ other: before, change: 'added' }} />
          </VersionBox>
        </div>
      )}
      {!changed && <FieldValue field={field} data={before} />}
    </div>
  )
}
