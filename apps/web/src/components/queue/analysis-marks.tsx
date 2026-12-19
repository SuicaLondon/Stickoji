import { useI18n } from '../../hooks/app/use-i18n'
import {
  analysisParts,
  type AnalysisCounts,
  type AnalysisPart,
} from '../../utils/queue/analysis-counts'
import { StatusMark, type Status } from '../ui/status-mark'

// The mark each part shares with the sticker tiles and the queue.
const marks: Record<AnalysisPart, Status> = {
  analyzed: 'analyzed',
  queued: 'queued',
  failed: 'failed',
  ready: 'unanalyzed',
}

// Where the analysis of a collection or a sticker set stands, part by part. Parts without
// stickers are left out.
export function AnalysisMarks({ counts }: { counts: AnalysisCounts | undefined }) {
  const { messages, t } = useI18n()
  if (counts === undefined) return null
  const m = messages.analysisBatch.counts
  return analysisParts
    .filter((part) => counts[part] > 0)
    .map((part) => (
      <StatusMark key={part} status={marks[part]} label={t(m[part], { count: counts[part] })} />
    ))
}
