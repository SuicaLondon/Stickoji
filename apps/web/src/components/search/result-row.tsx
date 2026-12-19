import { useI18n } from '../../hooks/app/use-i18n'
import { useRoute } from '../../hooks/app/use-route'
import { useComparison } from '../../hooks/search/use-comparison'
import type { Panel, SearchMode } from '../../types/api'
import { formatList } from '../../utils/i18n/format'
import { StickerThumb } from '../sticker/sticker-thumb'
import { AgreementDots } from './agreement-dots'

type Result = Panel['results'][number]

// One ranked result. It opens the sticker in the library. While pointed at or focused it marks
// and plays the same sticker in every lane. The list already numbers rows for assistive
// technology, so the drawn rank is hidden.
export function ResultRow({
  mode,
  result,
  rank,
}: {
  mode: SearchMode
  result: Result
  rank: number
}) {
  const { messages, locale, t } = useI18n()
  const m = messages.search
  const { navigate } = useRoute()
  const { stickers, found, linked, link } = useComparison()
  const modes = found.get(result.id)
  const others = (modes ?? []).filter((other) => other !== mode).map((other) => m.modes[other])
  const active = linked === result.id
  return (
    <li>
      <button
        type="button"
        data-linked={active}
        onClick={() => navigate('library', { sticker: result.id })}
        onMouseEnter={() => link(result.id)}
        onMouseLeave={() => link(null)}
        onFocus={() => link(result.id)}
        onBlur={() => link(null)}
        className="flex w-full items-center gap-2.5 rounded-control px-2 py-1.5 text-left transition-colors duration-150 linked:bg-sunken"
      >
        <span aria-hidden className="w-4 shrink-0 text-right font-mono text-data text-faint">
          {rank}
        </span>
        <StickerThumb art={stickers.get(result.id)} size="md" animate={active} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-small font-semibold">
            {result.text || result.description}
          </span>
          <span className="flex items-center gap-2 text-data text-muted">
            <span className="font-mono">
              <span className="sr-only">{m.score} </span>
              {result.score.toFixed(3)}
            </span>
            {modes && <AgreementDots found={modes} />}
          </span>
        </span>
        {others.length > 0 && (
          <span className="sr-only">{t(m.alsoFound, { modes: formatList(others, locale) })}</span>
        )}
      </button>
    </li>
  )
}
