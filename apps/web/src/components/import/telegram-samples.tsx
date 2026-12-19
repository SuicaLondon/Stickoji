import { useI18n } from '../../hooks/app/use-i18n'
import type { TelegramPreview } from '../../types/api'
import { cn } from '../../utils/shared/cn'
import { catalogCode } from '../../utils/sticker/catalog-code'
import { StickerThumb } from '../sticker/sticker-thumb'

const slot = 'sm:w-28'

// The staged samples, then a slot counting the stickers that only the import will download.
// Four slots share a phone's width; wider screens give each a fixed size.
export function TelegramSamples({ preview }: { preview: TelegramPreview }) {
  const { messages, t } = useI18n()
  const m = messages.import.telegram
  const rest = preview.stickerCount - preview.samples.length
  return (
    <ul
      aria-label={t(m.samples, { name: preview.name })}
      className="grid grid-cols-4 gap-2 sm:flex sm:flex-wrap"
    >
      {preview.samples.map((sample, index) => (
        // Keyed by position: a set may repeat the same artwork.
        <li key={index} className={slot}>
          <StickerThumb art={sample} size="fill" label={catalogCode(sample.digest)} />
        </li>
      ))}
      {rest > 0 && (
        <li
          className={cn(
            'flex aspect-square items-center justify-center rounded-control border-2 border-dashed border-line-strong p-1 text-center text-small font-bold text-muted',
            slot,
          )}
        >
          {t(m.more, { count: rest })}
        </li>
      )}
    </ul>
  )
}
