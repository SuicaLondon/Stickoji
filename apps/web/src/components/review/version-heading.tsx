import type { ReactNode } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import { formatDate } from '../../utils/i18n/format'

// Which version a column holds: where it came from and when. An analysis names the model and
// prompt that wrote it; a manual correction names itself.
export function VersionHeading({
  label,
  source,
  time,
  model,
  action,
}: {
  label: string
  source: string
  time: string
  // The model and prompt version, or nothing for a manual correction.
  model?: string
  action?: ReactNode
}) {
  const { locale } = useI18n()
  return (
    <div className="flex items-start justify-between gap-2 rounded-control bg-canvas px-3 py-2">
      <div className="flex min-w-0 flex-col">
        <p className="text-small font-bold">{label}</p>
        <p className="text-data text-muted">
          {source} · <time dateTime={time}>{formatDate(time, locale)}</time>
        </p>
        {model && <p className="truncate font-mono text-data text-faint">{model}</p>}
      </div>
      {action}
    </div>
  )
}
