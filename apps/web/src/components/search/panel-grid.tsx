import { useState } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import { ComparisonContext } from '../../hooks/search/use-comparison'
import type { SearchSession } from '../../hooks/search/use-search-session'
import { searchModes } from '../../utils/search/search-run'
import { Hint } from '../ui/hint'
import { SearchPanel } from './search-panel'

// The four lanes side by side, stacked two by two on tablets and one by one on phones. A line
// above them explains the playground before the first search, then the agreement dots after a
// full comparison.
export function PanelGrid({ session }: { session: SearchSession }) {
  const { messages } = useI18n()
  const m = messages.search
  const [linked, setLinked] = useState<string | null>(null)
  const idle = session.run === undefined && session.running === null
  return (
    <ComparisonContext
      value={{ stickers: session.stickers, found: session.found, linked, link: setLinked }}
    >
      {idle && <Hint>{m.idle}</Hint>}
      {session.found.size > 0 && <Hint>{m.agreement}</Hint>}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-panels">
        {searchModes.map((mode) => (
          <SearchPanel key={mode} mode={mode} session={session} />
        ))}
      </div>
    </ComparisonContext>
  )
}
