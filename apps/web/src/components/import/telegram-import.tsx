import { useRef, useState } from 'react'
import { useI18n, type I18n } from '../../hooks/app/use-i18n'
import {
  useTelegramImport,
  type TelegramImport as Flow,
} from '../../hooks/import/use-telegram-import'
import { importingStatus } from '../../utils/import/telegram-status'
import { TelegramLinkForm } from './telegram-link-form'
import { TelegramPreviewSkeleton } from './telegram-preview-skeleton'
import { TelegramReceipt } from './telegram-receipt'
import { TelegramSetPreview } from './telegram-set-preview'

// What a screen reader hears as the flow moves on. Failures announce themselves as alerts, so
// the status stays quiet beside one.
function announcement(flow: Flow, { messages, t }: I18n) {
  const m = messages.import.telegram
  if (flow.previewing.isPending) return m.fetching
  if (flow.preview === null) return ''
  if (flow.confirming.isPending) return importingStatus(flow.preview, m, t)
  if (flow.confirming.isError) return ''
  return t(m.ready, { name: flow.preview.name, count: flow.preview.stickerCount })
}

// A Telegram share link: preview the set, confirm it, then add it to collections. Starting
// over returns focus to the link field.
export function TelegramImport() {
  const i18n = useI18n()
  const flow = useTelegramImport()
  const input = useRef<HTMLInputElement>(null)
  const [again, setAgain] = useState(false)
  if (flow.imported)
    return (
      <TelegramReceipt
        imported={flow.imported}
        onAnother={() => {
          setAgain(true)
          flow.reset()
        }}
      />
    )
  return (
    <>
      <p role="status" className="sr-only">
        {announcement(flow, i18n)}
      </p>
      <TelegramLinkForm flow={flow} inputRef={input} autoFocus={again} />
      {flow.previewing.isPending && <TelegramPreviewSkeleton />}
      {flow.preview && (
        <TelegramSetPreview
          preview={flow.preview}
          flow={flow}
          onClear={() => {
            flow.reset()
            input.current?.focus()
          }}
        />
      )}
    </>
  )
}
