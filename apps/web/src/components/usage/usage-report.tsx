import { BarChart3 } from 'lucide-react'
import { useI18n } from '../../hooks/app/use-i18n'
import type { Usage } from '../../types/api'
import { EmptyState } from '../ui/empty-state'
import { Hint } from '../ui/hint'
import { UsageTable } from './usage-table'

// Monthly and daily breakdowns in UTC, once any provider call has been recorded.
export function UsageReport({ usage }: { usage: Usage }) {
  const { messages } = useI18n()
  const m = messages.usage
  if (usage.daily.length === 0) return <EmptyState icon={BarChart3} title={m.empty} />
  return (
    <>
      <Hint>{m.unknownNote}</Hint>
      <UsageTable rows={usage.monthly} caption={m.monthly} />
      <UsageTable rows={usage.daily} caption={m.daily} />
    </>
  )
}
