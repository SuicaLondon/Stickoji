import type { ReactNode } from 'react'
import type { ReviewField } from '../../utils/review/review-fields'

export type FieldGroup = { title: string; fields: ReviewField[] }

// Fields under titled sections, each title with its count. An empty section is left out. The
// caller renders each field, so choosing and read-only comparing stay separate.
export function FieldGroups({
  groups,
  renderField,
}: {
  groups: FieldGroup[]
  renderField: (field: ReviewField) => ReactNode
}) {
  return groups
    .filter((group) => group.fields.length > 0)
    .map((group) => (
      <section key={group.title} aria-label={group.title} className="flex flex-col gap-3">
        <h3 className="font-display text-title">
          {group.title} <span className="text-muted">{group.fields.length}</span>
        </h3>
        {group.fields.map(renderField)}
      </section>
    ))
}
