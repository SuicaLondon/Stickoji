import { CircleAlert, CircleHelp, CornerDownRight, type LucideIcon } from 'lucide-react'
import { useI18n } from '../../hooks/app/use-i18n'
import type { Panel } from '../../types/api'
import { cn } from '../../utils/shared/cn'
import { ModeChip } from './mode-chip'

const flags: Record<'error' | 'clarify', { icon: LucideIcon; tone: string }> = {
  error: { icon: CircleAlert, tone: 'text-danger' },
  clarify: { icon: CircleHelp, tone: 'text-info' },
}

// How the panel's request ended when it did not simply succeed.
export function PanelStatus({ panel }: { panel: Panel }) {
  const { messages, t } = useI18n()
  const m = messages.search
  if (panel.status === 'fallback')
    return (
      <span className="relative flex flex-wrap items-center gap-1 text-small text-muted">
        <CornerDownRight aria-hidden className="size-3.5" />
        <span className="sr-only">{t(m.fallback, { mode: m.modes[panel.actualMode] })}</span>
        <span aria-hidden>{m.answeredBy}</span>
        <ModeChip mode={panel.actualMode} />
      </span>
    )
  if (panel.status === 'ok') return null
  const { icon: Icon, tone } = flags[panel.status]
  return (
    <span className={cn('flex items-center gap-1 text-small font-medium', tone)}>
      <Icon aria-hidden className="size-3.5" />
      {m[panel.status]}
    </span>
  )
}
