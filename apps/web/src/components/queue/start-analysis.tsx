import { Sparkles } from 'lucide-react'
import { useState } from 'react'
import { canAnalyzeSticker, hostedDashboard } from '../../dashboard'
import type { Sticker } from '../../types/api'
import { useI18n } from '../../hooks/app/use-i18n'
import type { AnalysisCounts, AnalysisScope } from '../../utils/queue/analysis-counts'
import { cn } from '../../utils/shared/cn'
import { Button } from '../ui/button'
import { AnalysisDialog } from './analysis-dialog'

export function StartAnalysis({
  scope,
  name,
  counts,
  sticker,
  size = 'sm',
}: {
  scope: AnalysisScope
  // What the admin is about to analyze, for the dialog and the accessible name.
  name: string
  counts: AnalysisCounts | undefined
  sticker?: Sticker
  size?: 'sm' | 'md'
}) {
  const { messages, t } = useI18n()
  const m = messages.analysisBatch
  const [selection, setSelection] = useState<AnalysisScope>()
  const [queued, setQueued] = useState<number>()
  if (!counts) return null
  if (hostedDashboard && (scope.type !== 'sticker' || !canAnalyzeSticker(sticker))) return null
  const ready = counts.ready > 0
  if (hostedDashboard && !selection && !ready && !counts.analyzed) return null
  let hint: string | undefined
  if (!ready) hint = m.nothingReady
  let result = ''
  if (queued === 0) result = m.noneQueued
  if (queued) result = t(m.queued, { count: queued })
  return (
    <>
      <span
        role="status"
        className={cn(
          'text-small text-muted empty:absolute',
          scope.type === 'sticker' && 'sr-only',
        )}
      >
        {result}
      </span>
      {(counts.analyzed > 0 || counts.finished) && (
        <Button
          size={size}
          aria-haspopup="dialog"
          unavailable={counts.analyzed === 0}
          onClick={() => {
            setQueued(undefined)
            setSelection({ ...scope, reanalyze: true })
          }}
        >
          {messages.inspector.reanalyze}
          {scope.type !== 'sticker' && <span className="sr-only"> {name}</span>}
        </Button>
      )}
      {!counts.finished && (
        <Button
          size={size}
          aria-haspopup="dialog"
          unavailable={!ready}
          title={hint}
          onClick={() => {
            setQueued(undefined)
            setSelection(scope)
          }}
        >
          <Sparkles aria-hidden className="size-4" />
          {m.start}
          <span className="sr-only"> {name}</span>
        </Button>
      )}
      {selection && (
        <AnalysisDialog
          scope={selection}
          name={name}
          onQueued={setQueued}
          onClose={() => setSelection(undefined)}
        />
      )}
    </>
  )
}
