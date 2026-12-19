import { useI18n } from '../../hooks/app/use-i18n'
import type { Revision } from '../../types/api'
import { Hint } from '../ui/hint'
import { Skeleton } from '../ui/skeleton'
import { AnalysisFields } from './analysis-fields'

// The active revision supplies the fields that search reads, with its model and prompt.
export function ActiveAnalysis({ revisions }: { revisions: Revision[] | undefined }) {
  const { messages } = useI18n()
  const m = messages.inspector
  if (revisions === undefined) return <Skeleton className="h-40" />
  const active = revisions.find((revision) => revision.active)
  if (active === undefined) return <Hint tone="faint">{m.notAnalyzed}</Hint>
  return (
    <>
      <AnalysisFields data={active.data} />
      <Hint size="data" className="font-mono">
        {active.model} · {m.prompt} {active.prompt_version}
      </Hint>
    </>
  )
}
