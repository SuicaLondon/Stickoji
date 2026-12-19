import { CircleCheck } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { hostedDashboard, hostedStickerAnalysis } from '../../dashboard'
import { useI18n } from '../../hooks/app/use-i18n'
import { useRoute } from '../../hooks/app/use-route'
import { Button } from '../ui/button'
import { Panel } from '../ui/panel'

// What an import saved, then where to go next. The button that confirmed the import is gone,
// so focus moves to the outcome.
export function ImportReceipt({
  title,
  anotherLabel,
  onAnother,
  children,
}: {
  title: string
  anotherLabel: string
  onAnother: () => void
  children: ReactNode
}) {
  const { messages } = useI18n()
  const { navigate } = useRoute()
  const m = messages.import
  const id = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  return (
    <Panel as="section" aria-labelledby={id} className="flex flex-col items-start gap-3 p-5">
      <h2
        id={id}
        ref={heading}
        tabIndex={-1}
        className="flex items-center gap-2 font-display text-heading text-balance"
      >
        <CircleCheck aria-hidden className="size-5 shrink-0 text-ok" />
        {title}
      </h2>
      {children}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={() => navigate('library')}>
          {m.viewLibrary}
        </Button>
        {(!hostedDashboard || hostedStickerAnalysis) && (
          <Button onClick={() => navigate('queue')}>{m.viewQueue}</Button>
        )}
        <Button variant="ghost" onClick={onAnother}>
          {anotherLabel}
        </Button>
      </div>
    </Panel>
  )
}
