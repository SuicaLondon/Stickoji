import { useAccess } from '../../hooks/app/use-access'
import { useI18n } from '../../hooks/app/use-i18n'
import type { Panel, SearchMode } from '../../types/api'
import { formatMicros, formatMs, formatNumber } from '../../utils/i18n/format'
import { cn } from '../../utils/shared/cn'

type Stat = { term: string; value: string; className?: string }

// What the lane's request took: time, provider calls, tokens, cost and, for the agent, tools.
// Each lane lists them in the same order, so the figures line up across the comparison.
export function PanelStats({ mode, panel }: { mode: SearchMode; panel: Panel }) {
  const { canViewUsage } = useAccess()
  const { messages, t, locale } = useI18n()
  const m = messages.search
  const unknown = messages.common.unknown
  const number = (value: number | null) => formatNumber(value, locale, unknown)

  // Unknown token counts collapse to one word; modes without provider calls used none.
  function tokens() {
    if (panel.providerCalls === 0) return '0'
    if (panel.inputTokens === null && panel.outputTokens === null) return unknown
    return t(m.tokensValue, {
      input: number(panel.inputTokens),
      output: number(panel.outputTokens),
    })
  }

  const stats: Stat[] = [{ term: m.elapsed, value: formatMs(panel.elapsedMs, locale, unknown) }]
  if (canViewUsage)
    stats.push(
      { term: m.calls, value: String(panel.providerCalls) },
      { term: m.tokens, value: tokens(), className: 'whitespace-nowrap' },
      { term: m.cost, value: formatMicros(panel.costMicros, locale, unknown) },
    )
  if (mode === 'agent')
    stats.push({
      term: m.tools,
      value: t(m.toolsValue, { used: panel.tools.length, limit: panel.toolLimit }),
    })

  return (
    <dl className="flex flex-col gap-0.5 text-data">
      {stats.map((stat) => (
        <div key={stat.term} className="flex justify-between gap-3">
          <dt className="text-muted">{stat.term}</dt>
          <dd className={cn('text-right font-mono', stat.className)}>{stat.value}</dd>
        </div>
      ))}
    </dl>
  )
}
