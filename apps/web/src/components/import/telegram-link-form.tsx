import { useId, type Ref } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import type { TelegramImport } from '../../hooks/import/use-telegram-import'
import { useTelegramError } from '../../hooks/import/use-telegram-error'
import { Button } from '../ui/button'
import { Hint } from '../ui/hint'
import { Input } from '../ui/input'
import { Notice } from '../ui/notice'
import { Panel } from '../ui/panel'

// Once a preview is on screen, importing it is the primary action, so previewing steps back.
function previewVariant(flow: TelegramImport) {
  if (flow.preview) return 'secondary'
  return 'primary'
}

// The share link and its preview request. A failed preview explains itself under the form and
// clears as soon as the link changes. The link is read-only while its set is imported.
export function TelegramLinkForm({
  flow,
  inputRef,
  autoFocus,
}: {
  flow: TelegramImport
  inputRef: Ref<HTMLInputElement>
  autoFocus: boolean
}) {
  const { messages } = useI18n()
  const telegramError = useTelegramError()
  const m = messages.import.telegram
  const titleId = useId()
  const inputId = useId()
  const hintId = useId()
  return (
    <Panel
      as="form"
      aria-labelledby={titleId}
      className="flex flex-col gap-3 p-5"
      onSubmit={(event) => {
        event.preventDefault()
        flow.previewLink()
      }}
    >
      <h2 id={titleId} className="font-display text-title">
        {m.title}
      </h2>
      <div className="flex flex-col gap-1">
        <label htmlFor={inputId} className="text-label text-muted">
          {m.link}
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            ref={inputRef}
            id={inputId}
            value={flow.link}
            onChange={(event) => flow.setLink(event.target.value)}
            placeholder={m.placeholder}
            aria-describedby={hintId}
            readOnly={flow.confirming.isPending}
            autoFocus={autoFocus}
            autoComplete="off"
            spellCheck={false}
            inputMode="url"
            enterKeyHint="go"
            maxLength={256}
            className="min-w-64 flex-1"
          />
          <Button
            type="submit"
            variant={previewVariant(flow)}
            disabled={flow.blank || flow.confirming.isPending}
            busy={flow.previewing.isPending}
            busyLabel={m.previewing}
          >
            {m.preview}
          </Button>
        </div>
        <Hint id={hintId}>{m.linkHint}</Hint>
      </div>
      {flow.previewing.isError && (
        <Notice tone="danger">{telegramError('preview', flow.previewing.error)}</Notice>
      )}
    </Panel>
  )
}
