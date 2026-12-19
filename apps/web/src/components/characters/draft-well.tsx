import { Sparkles } from 'lucide-react'
import { useRef, useState } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import type { CharacterForm } from '../../hooks/characters/use-character-form'
import { isNamed } from '../../utils/characters/character-form'
import { formatMicros } from '../../utils/i18n/format'
import { Button } from '../ui/button'
import { Notice } from '../ui/notice'
import { DraftDialog } from './draft-dialog'

// Discard restores earlier values and returns focus to the draft button.
export function DraftWell({ form }: { form: CharacterForm }) {
  const { messages, locale, t } = useI18n()
  const m = messages.characters.draft
  const [open, setOpen] = useState(false)
  const discard = useRef<HTMLButtonElement>(null)
  const start = useRef<HTMLButtonElement>(null)
  const ready = isNamed(form.values)
  let explanation = m.needs
  if (ready) explanation = m.body
  return (
    <>
      {form.draft && (
        <Notice
          tone="ok"
          action={
            <Button
              ref={discard}
              size="sm"
              onClick={() => {
                form.discardDraft()
                requestAnimationFrame(() => start.current?.focus())
              }}
            >
              {m.discard}
            </Button>
          }
        >
          {t(m.ready, {
            cost: formatMicros(form.draft.costMicros, locale, messages.common.unknown),
          })}
        </Notice>
      )}
      {!form.draft && (
        <div className="flex flex-col gap-3 rounded-slot border border-dashed border-line-strong p-3 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 gap-2.5">
            <Sparkles aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
            <div className="flex min-w-0 flex-col gap-0.5">
              <p className="text-body font-bold">{m.title}</p>
              <p className="text-small text-muted">{explanation}</p>
            </div>
          </div>
          <Button
            ref={start}
            size="sm"
            aria-haspopup="dialog"
            unavailable={!ready}
            title={titleFor(ready, m.needs)}
            onClick={() => setOpen(true)}
          >
            {m.action}
          </Button>
        </div>
      )}
      <DraftDialog
        form={form}
        open={open}
        onClose={() => {
          setOpen(false)
          discard.current?.focus()
        }}
      />
    </>
  )
}

function titleFor(ready: boolean, reason: string) {
  if (ready) return undefined
  return reason
}
