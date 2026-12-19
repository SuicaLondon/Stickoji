import { useState } from 'react'
import { hostedDashboard } from '../../dashboard'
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
  if (hostedDashboard) panels = ['description', 'text']
  return (
    <ComparisonContext
      value={{ stickers: session.stickers, found: session.found, linked, link: setLinked }}
    >
      {idle && !hostedDashboard && <Hint>{m.idle}</Hint>}
      {session.found.size > 0 && <Hint>{m.agreement}</Hint>}
      <div
        className={cn(
          'grid grid-cols-1 gap-4 md:grid-cols-2',
          !hostedDashboard && 'xl:grid-cols-panels',
        )}
      >
        {panels.map((mode) => (
          <SearchPanel key={mode} mode={mode} session={session} />
        ))}
      </div>
    </ComparisonContext>
  )
}
