import { useI18n } from '../../hooks/app/use-i18n'
import type { AnalysisState } from '../../hooks/queue/use-analysis-state'
import type { Sticker } from '../../types/api'
import { AnalysisMarks } from '../queue/analysis-marks'

// How many stickers a group shows and where their analysis stands. Both follow the library
// filter, so they always describe the tiles beneath them.
export function StickerFacts({
  stickers,
  analysis,
}: {
  stickers: Sticker[]
  analysis: AnalysisState
}) {
  const { messages, t } = useI18n()
  return (
    <>
      <span>{t(messages.library.count, { count: stickers.length })}</span>
      <AnalysisMarks counts={analysis.tally(stickers)} />
    </>
  )
}
