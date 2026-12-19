import { useId } from 'react'
import { useI18n, type I18n } from '../../hooks/app/use-i18n'
import type { TelegramImport } from '../../hooks/import/use-telegram-import'
import { useTelegramError } from '../../hooks/import/use-telegram-error'
import type { TelegramPreview } from '../../types/api'
import { Button } from '../ui/button'
import { Notice } from '../ui/notice'
import { Panel } from '../ui/panel'
import { TelegramAnalysisNote } from './telegram-analysis-note'
import { TelegramImporting } from './telegram-importing'
import { TelegramSamples } from './telegram-samples'

// A saved set is reused rather than imported again.
function confirmLabel(preview: TelegramPreview, { messages, t }: I18n) {
  const m = messages.import.telegram
  if (preview.alreadyImported) return m.useSaved
  return t(m.confirm, { count: preview.stickerCount })
}

// The set as Telegram describes it, the samples staged so far and what confirming will do.
// While the import runs, its progress takes the place of that explanation and the samples stay,
// so the set being imported remains in view. A failed import keeps this preview on screen, so
// the same preview can be confirmed again.
export function TelegramSetPreview({
  preview,
  flow,
  onClear,
}: {
  preview: TelegramPreview
  flow: TelegramImport
  onClear: () => void
}) {
  const i18n = useI18n()
  const { messages, t } = i18n
  const telegramError = useTelegramError()
  const m = messages.import.telegram
  const id = useId()
  const { confirming } = flow
  return (
    <Panel as="section" aria-labelledby={id} className="flex flex-col gap-4 p-5">
      <div>
        <h2 id={id} className="font-display text-heading text-balance break-words">
          {preview.name}
        </h2>
        <p className="text-small text-muted">{t(m.count, { count: preview.stickerCount })}</p>
      </div>
      <TelegramSamples preview={preview} />
      {confirming.isPending && <TelegramImporting preview={preview} />}
      {!confirming.isPending && <TelegramAnalysisNote preview={preview} />}
      {confirming.isError && (
        <Notice tone="danger">{telegramError('confirm', confirming.error)}</Notice>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          busy={confirming.isPending}
          busyLabel={m.importing}
          onClick={flow.confirm}
        >
          {confirmLabel(preview, i18n)}
        </Button>
        <Button variant="ghost" disabled={confirming.isPending} onClick={onClear}>
          {messages.import.clear}
        </Button>
      </div>
    </Panel>
  )
}
