import { useI18n } from '../../hooks/app/use-i18n'
import type { Revision } from '../../types/api'
import { formatDate } from '../../utils/i18n/format'
import { modelOf } from '../../utils/review/version-source'
import { Select } from '../ui/select'

// One side of a revision comparison: which revision it shows and the model that wrote it.
export function RevisionPicker({
  label,
  revision,
  revisions,
  numberOf,
  onChange,
}: {
  label: string
  revision: Revision
  revisions: Revision[]
  numberOf: (revision: Revision) => number
  onChange: (id: string) => void
}) {
  const { messages, locale, t } = useI18n()
  const m = messages.inspector
  const nameOf = (item: Revision) => {
    const parts = [t(m.revision, { n: numberOf(item) }), formatDate(item.created_at, locale)]
    if (item.active) parts.push(m.active)
    return parts.join(' · ')
  }
  const model = modelOf(revision.model, revision.prompt_version)
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-control bg-canvas px-3 py-2">
      <span aria-hidden className="text-small font-bold">
        {label}
      </span>
      <Select label={label} value={revision.id} onValueChange={onChange}>
        {revisions.map((item) => (
          <option key={item.id} value={item.id}>
            {nameOf(item)}
          </option>
        ))}
      </Select>
      {model && <p className="truncate font-mono text-data text-faint">{model}</p>}
    </div>
  )
}
