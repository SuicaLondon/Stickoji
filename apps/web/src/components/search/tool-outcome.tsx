import { useI18n } from '../../hooks/app/use-i18n'
import type { Panel } from '../../types/api'

export function ToolOutcome({ tool }: { tool: Panel['tools'][number] }) {
  const { messages, t } = useI18n()
  const m = messages.search.toolStatus
  if (tool.status === 'error') return <span className="shrink-0 text-danger">{m.error}</span>
  return <span className="shrink-0 text-muted">{t(m.ok, { count: tool.count })}</span>
}
