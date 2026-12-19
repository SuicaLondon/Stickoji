import { useI18n } from '../../hooks/app/use-i18n'
import type { UsageRow } from '../../types/api'
import { Panel } from '../ui/panel'
import { TableHead, type Column } from '../ui/table-head'
import { UsageTableRow } from './usage-table-row'

const textColumns = ['period', 'operation', 'model', 'outcome'] as const
const numberColumns = [
  'calls',
  'input',
  'output',
  'cost',
  'unknownCosts',
  'reserved',
  'latency',
] as const

// Usage rows as returned by the API, one per period, operation, model and outcome.
export function UsageTable({ rows, caption }: { rows: UsageRow[]; caption: string }) {
  const { messages } = useI18n()
  const m = messages.usage
  const columns: Column[] = [
    ...textColumns.map((key) => ({ key, label: m[key] })),
    ...numberColumns.map((key) => ({ key, label: m[key], className: 'text-right' })),
  ]
  return (
    <Panel className="overflow-x-auto">
      <table className="w-full min-w-4xl text-left text-small">
        <caption className="px-4 pt-4 pb-2 text-left font-display text-title">{caption}</caption>
        <TableHead columns={columns} />
        <tbody className="divide-y divide-line">
          {rows.map((row) => (
            <UsageTableRow
              key={`${row.period}-${row.operation}-${row.model}-${row.outcome}`}
              row={row}
            />
          ))}
        </tbody>
      </table>
    </Panel>
  )
}
