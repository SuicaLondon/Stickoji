import { useI18n } from '../../hooks/app/use-i18n'
import type { CollectionPage } from '../../utils/collections/collection-pages'
import type { AnalysisCounts } from '../../utils/queue/analysis-counts'
import { AnalysisMarks } from '../queue/analysis-marks'

// What a collection holds and where its analysis stands, the same on its card and its page. The
// sticker count announces itself, since membership changes on the page move it.
export function CollectionFacts({
  page,
  counts,
}: {
  page: CollectionPage
  counts: AnalysisCounts | undefined
}) {
  const { messages, t } = useI18n()
  const m = messages.collections
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-small text-muted">
      <span>{t(m.sets, { count: page.sets })}</span>
      <span role="status">{t(m.members, { count: page.stickers })}</span>
      <AnalysisMarks counts={counts} />
    </span>
  )
}
