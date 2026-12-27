import { useEffect, useRef } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import { formatList } from '../../utils/i18n/format'
import { cn } from '../../utils/shared/cn'
import { Button } from '../ui/button'
import { Notice } from '../ui/notice'

// Fields this form changed that were also saved somewhere else since it opened, such as in
// another tab. Saving would replace that change, so the admin keeps one version first. `waiting`
// says why this version can't be saved yet. On a phone the buttons take their own row under the
// message. Elsewhere `className` can stack them.
export function EditConflict<Field extends string>({
  form,
  labels,
  waiting,
  className,
}: {
  form: {
    clashes: Field[]
    saving: boolean
    // The last save stopped at a clash it found.
    refused?: boolean
    keepMine: () => void
    takeSaved: () => void
  }
  labels: Record<Field, string>
  waiting?: string
  className?: string
}) {
  const { messages, locale, t } = useI18n()
  const m = messages.characters.conflict
  const answers = useRef<HTMLSpanElement>(null)
  // Enter in a field above can raise the question below the visible page. Focus stays in the field,
  // so a second Enter gives no answer by accident. It comes into view only once, although the
  // effect runs again after SessionGate has hidden the page.
  const shown = useRef(false)
  useEffect(() => {
    if (form.refused && !shown.current) answers.current?.scrollIntoView({ block: 'nearest' })
    shown.current = form.refused === true
  }, [form.refused])
  if (form.clashes.length === 0) return null
  let saving: string | undefined
  if (form.saving) saving = messages.common.saving
  const fields = formatList(
    form.clashes.map((field) => labels[field]),
    locale,
  )
  return (
    <Notice
      tone="warn"
      className={cn('flex-wrap', className)}
      action={
        <span
          ref={answers}
          className="flex shrink-0 scroll-my-4 flex-wrap gap-1.5 max-sm:w-full max-sm:justify-end"
        >
          <Button
            size="sm"
            busy={form.saving}
            unavailable={waiting !== undefined}
            title={waiting}
            onClick={form.keepMine}
          >
            {m.keepMine}
          </Button>
          <Button size="sm" unavailable={form.saving} title={saving} onClick={form.takeSaved}>
            {m.takeSaved}
          </Button>
        </span>
      }
    >
      {t(m.body, { fields })}
    </Notice>
  )
}
