import { useI18n } from '../../hooks/app/use-i18n'
import type { Revision } from '../../types/api'
import { Hint } from '../ui/hint'
import { Skeleton } from '../ui/skeleton'
import { RevisionItem } from './revision-item'

// Read-only revisions, newest first, numbered from the oldest.
export function RevisionHistory({ revisions }: { revisions: Revision[] | undefined }) {
  const { messages } = useI18n()
  if (revisions === undefined) return <Skeleton className="h-16" />
  if (revisions.length === 0) return <Hint tone="faint">{messages.inspector.notAnalyzed}</Hint>
  return (
    <ol className="flex flex-col gap-1.5">
      {revisions.map((revision, index) => (
        <li key={revision.id}>
          <RevisionItem revision={revision} number={revisions.length - index} />
        </li>
      ))}
    </ol>
  )
}
