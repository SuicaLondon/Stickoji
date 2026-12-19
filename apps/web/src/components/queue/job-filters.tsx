import { useI18n } from '../../hooks/app/use-i18n'
import { jobStates, type JobFilter } from '../../utils/queue/jobs'
import { FilterChips } from '../ui/filter-chips'

const filters: JobFilter[] = ['all', ...jobStates]

export function JobFilters({
  counts,
  value,
  onChange,
}: {
  counts: Record<JobFilter, number>
  value: JobFilter
  onChange: (filter: JobFilter) => void
}) {
  const { messages } = useI18n()
  const m = messages.queue
  const labels: Record<JobFilter, string> = { ...messages.status, all: m.all }
  const options = filters.map((id) => ({ id, label: labels[id], count: counts[id] }))
  return <FilterChips label={m.state} options={options} value={value} onChange={onChange} />
}
