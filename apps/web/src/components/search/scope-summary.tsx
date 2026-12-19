import { useI18n } from '../../hooks/app/use-i18n'
import type { SearchSession } from '../../hooks/search/use-search-session'
import { Hint } from '../ui/hint'

// Under the collection chips: a prompt to choose a scope, a warning that it holds nothing
// searchable, or its size. The line keeps its height while a new scope loads.
export function ScopeSummary({ session }: { session: SearchSession }) {
  const { messages, t } = useI18n()
  const m = messages.search
  if (session.needsScope) return <Hint tone="warn">{m.selectPrompt}</Hint>
  if (session.selected.length === 0) return null
  if (session.emptyScope) return <Hint tone="warn">{m.emptyScope}</Hint>
  return (
    <Hint className="min-h-5">
      {session.inScope !== undefined &&
        t(m.scopeSize, { count: session.inScope, analyzed: session.analyzed })}
    </Hint>
  )
}
