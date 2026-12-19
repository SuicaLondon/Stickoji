import { useI18n } from '../../hooks/app/use-i18n'
import type { UsageRow } from '../../types/api'
import { formatMicros, formatMs, formatNumber } from '../../utils/i18n/format'
import { UsageCell } from './usage-cell'

// Null values render as Unknown, never as zero.
export function UsageTableRow({ row }: { row: UsageRow }) {
  const { messages, locale } = useI18n()
  const m = messages.usage
  const unknown = messages.common.unknown
  const number = (value: number | null) => formatNumber(value, locale, unknown)
  const money = (value: number | null) => formatMicros(value, locale, unknown)
  const cells = [
    { key: 'calls', value: number(row.calls), flagged: false },
    { key: 'input', value: number(row.input_tokens), flagged: row.input_tokens === null },
    { key: 'output', value: number(row.output_tokens), flagged: row.output_tokens === null },
    { key: 'cost', value: money(row.cost), flagged: row.cost === null },
    { key: 'unknown', value: number(row.unknown_costs), flagged: row.unknown_costs > 0 },
    { key: 'reserved', value: money(row.reserved), flagged: false },
    {
      key: 'latency',
      value: formatMs(row.latency_ms, locale, unknown),
      flagged: row.latency_ms === null,
    },
  ]
  return (
    <tr>
      <td className="px-3 py-1.5 font-mono text-data whitespace-nowrap">
        {row.period.slice(0, 10)}
      </td>
      <td className="px-3 py-1.5">{m.operations[row.operation]}</td>
      <td className="px-3 py-1.5 font-mono text-data whitespace-nowrap text-muted">{row.model}</td>
      <td className="px-3 py-1.5">{m.outcomes[row.outcome]}</td>
      {cells.map((cell) => (
        <UsageCell key={cell.key} value={cell.value} flagged={cell.flagged} />
      ))}
    </tr>
  )
}
