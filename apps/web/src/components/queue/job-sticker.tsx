import { useI18n } from '../../hooks/app/use-i18n'
import { routeHref } from '../../hooks/app/use-route'
import type { Job, Sticker } from '../../types/api'
import { formatShortDate } from '../../utils/i18n/format'
import { catalogCode } from '../../utils/sticker/catalog-code'
import { StickerThumb } from '../sticker/sticker-thumb'

// Links the job to its sticker in the library. Phones also see the job's date here. A row that
// already formatted the date passes it in.
export function JobSticker({
  job,
  sticker,
  created,
}: {
  job: Job
  sticker: Sticker | undefined
  created?: string
}) {
  const { locale } = useI18n()
  return (
    <a
      href={routeHref('library', { sticker: job.sticker_id })}
      className="flex items-center gap-2 hover:underline"
    >
      <StickerThumb art={sticker} />
      <span className="min-w-0">
        <span className="block font-mono text-data">
          {catalogCode(sticker?.digest ?? job.sticker_id)}
        </span>
        <span className="block text-data text-muted md:hidden">
          {created ?? formatShortDate(job.created_at, locale)}
        </span>
      </span>
    </a>
  )
}
