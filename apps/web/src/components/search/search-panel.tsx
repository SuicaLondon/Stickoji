import { useId } from 'react'
import { hostedDashboard } from '../../dashboard'
import { useI18n } from '../../hooks/app/use-i18n'
import type { SearchSession } from '../../hooks/search/use-search-session'
import type { SearchMode } from '../../types/api'
import { cn } from '../../utils/shared/cn'
import { Button } from '../ui/button'
import { Panel } from '../ui/panel'
import { ModeChip, modeInk } from './mode-chip'
import { PanelResults } from './panel-results'
import { PanelStats } from './panel-stats'
import { PanelStatus } from './panel-status'
import { ToolCallList } from './tool-call-list'

// One inked lane of the comparison. Its four parts sit on rows shared with the other lanes, so
// every result list starts on one line and rank 1 sits beside rank 1. A fallback adds the ink
// of the mode that answered.
export function SearchPanel({ mode, session }: { mode: SearchMode; session: SearchSession }) {
  const { messages } = useI18n()
  const m = messages.search
  const titleId = useId()
  const panel = session.run?.panels[mode]
  const running = session.isRunning(mode)
  let runLabel = m.runMode
  if (hostedDashboard && (mode === 'vector' || mode === 'agent')) runLabel = m.paidRun
  return (
    <Panel
      as="section"
      aria-labelledby={titleId}
      aria-busy={running || undefined}
      className="row-span-4 grid min-w-0 grid-rows-subgrid gap-y-0 overflow-hidden"
    >
      <span aria-hidden className="flex h-1.5">
        <span className={cn('flex-1', modeInk[mode].swatch)} />
        {panel?.status === 'fallback' && (
          <span className={cn('flex-1', modeInk[panel.actualMode].swatch)} />
        )}
      </span>
      <div className="flex flex-col gap-1 px-4 pt-3">
        <header className="flex items-center justify-between gap-2">
          <h2 id={titleId}>
            <ModeChip mode={mode} className="text-title" />
          </h2>
          <Button
            size="sm"
            disabled={!session.canRun(mode)}
            busy={session.running === mode}
            onClick={() => session.search(mode)}
          >
            {runLabel}
            <span className="sr-only"> {m.modes[mode]}</span>
          </Button>
        </header>
        <p className="text-data text-muted">{m.modeHints[mode]}</p>
      </div>
      <div className="flex flex-col gap-2.5 px-4 pt-3 empty:pt-0">
        {panel && <PanelStatus panel={panel} />}
        {panel?.message && <p className="text-small text-muted">{panel.message}</p>}
        {panel && <PanelStats mode={mode} panel={panel} />}
        {panel && panel.tools.length > 0 && <ToolCallList tools={panel.tools} />}
      </div>
      <div className="mt-3 border-t border-line px-2 py-3">
        <PanelResults mode={mode} panel={panel} running={running} emptyScope={session.emptyScope} />
      </div>
    </Panel>
  )
}
