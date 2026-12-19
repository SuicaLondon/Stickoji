import { useState } from 'react'
import { readOnlyPreview } from '../../api/client'
import { useI18n } from '../../hooks/app/use-i18n'
import { ComparisonContext } from '../../hooks/search/use-comparison'
import type { SearchSession } from '../../hooks/search/use-search-session'
import { searchModes } from '../../utils/search/search-run'
import { cn } from '../../utils/shared/cn'
import { Hint } from '../ui/hint'
import { SearchPanel } from './search-panel'

export function PanelGrid({ session }: { session: SearchSession }) {
  const { messages } = useI18n()
  const m = messages.search
  const [linked, setLinked] = useState<string | null>(null)
  const idle = session.run === undefined && session.running === null
  let panels = searchModes
  if (readOnlyPreview) panels = ['description', 'text']
  return (
    <ComparisonContext
      value={{ stickers: session.stickers, found: session.found, linked, link: setLinked }}
    >
      {idle && !readOnlyPreview && <Hint>{m.idle}</Hint>}
      {session.found.size > 0 && <Hint>{m.agreement}</Hint>}
      <div
        className={cn(
          'grid grid-cols-1 gap-4 md:grid-cols-2',
          !readOnlyPreview && 'xl:grid-cols-panels',
        )}
      >
        {panels.map((mode) => (
          <SearchPanel key={mode} mode={mode} session={session} />
        ))}
      </div>
    </ComparisonContext>
  )
}
