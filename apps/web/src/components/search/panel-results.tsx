import { useI18n } from '../../hooks/app/use-i18n'
import type { Messages } from '../../locales/en'
import type { Panel, SearchMode } from '../../types/api'
import { Hint } from '../ui/hint'
import { ResultList } from './result-list'
import { ResultSkeleton } from './result-skeleton'

type Props = {
  mode: SearchMode
  panel: Panel | undefined
  running: boolean
  emptyScope: boolean
}

// What a lane without results says. A failed lane says nothing here: its status and message
// already explain it.
function emptyNote(panel: Panel | undefined, emptyScope: boolean, m: Messages['search']) {
  if (panel === undefined) return m.notRun
  if (panel.status === 'error') return null
  if (emptyScope) return m.emptyScope
  return m.noResults
}

export function PanelResults({ mode, panel, running, emptyScope }: Props) {
  const { messages } = useI18n()
  if (running) return <ResultSkeleton />
  if (panel !== undefined && panel.results.length > 0)
    return <ResultList mode={mode} results={panel.results} />
  const note = emptyNote(panel, emptyScope, messages.search)
  if (note === null) return null
  return (
    <Hint tone="faint" className="px-2">
      {note}
    </Hint>
  )
}
