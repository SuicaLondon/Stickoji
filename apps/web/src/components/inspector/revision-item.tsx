import { useI18n } from '../../hooks/app/use-i18n'
import type { Revision } from '../../types/api'
import { formatDate } from '../../utils/i18n/format'
import { cn } from '../../utils/shared/cn'
import { AnalysisFields } from './analysis-fields'

// One saved analysis, collapsed to its number and time until the operator opens it.
export function RevisionItem({ revision, number }: { revision: Revision; number: number }) {
  const { messages, locale, t } = useI18n()
  const m = messages.inspector
  return (
    <details
      className={cn(
        'group rounded-control border border-line bg-paper',
        revision.active && 'border-cover',
      )}
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 px-2.5 py-2 text-small">
        <span className="font-bold">{t(m.revision, { n: number })}</span>
        {revision.active && (
          <span className="rounded-full bg-cover-soft px-2 text-data font-bold text-cover-deep">
            {m.active}
          </span>
        )}
        <span className="ml-auto text-muted">{formatDate(revision.created_at, locale)}</span>
      </summary>
      <div className="flex flex-col gap-3 border-t border-line p-3">
        <dl className="grid grid-cols-3 gap-x-3 gap-y-1 text-data">
          <dt className="text-muted">{m.model}</dt>
          <dd className="col-span-2 font-mono">{revision.model}</dd>
          <dt className="text-muted">{m.prompt}</dt>
          <dd className="col-span-2 font-mono">{revision.prompt_version}</dd>
          <dt className="text-muted">{m.embeddingModel}</dt>
          <dd className="col-span-2 font-mono">{revision.embedding_model}</dd>
        </dl>
        <AnalysisFields data={revision.data} />
      </div>
    </details>
  )
}
