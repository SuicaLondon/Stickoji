import { Sparkles } from 'lucide-react'
import { useId, useState } from 'react'
import { hostedDashboard } from '../../dashboard'
import type { Sticker } from '../../types/api'
import { useI18n } from '../../hooks/app/use-i18n'
import type { AnalysisCounts, AnalysisScope } from '../../utils/queue/analysis-counts'
import { cn } from '../../utils/shared/cn'
import { Button } from '../ui/button'
import { Hint } from '../ui/hint'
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
  const reasonId = useId()
  if (!counts || (hostedDashboard && !counts.hosted)) return null
  if (counts.hosted?.supported === 0 && counts.total > 0 && !selection) {
    let reason = m.supportedFormats
    if (sticker && !sticker.telegramBacked) reason = m.missingTelegramFile
    return (
      <>
        <Button size={size} unavailable aria-describedby={reasonId}>
          {m.start}
          <span className="sr-only"> {name}</span>
        </Button>
        <Hint id={reasonId} className="max-w-60">
          {reason}
        </Hint>
      </>
    )
  }
  const eligible = counts.hosted ?? counts
  const ready = eligible.ready > 0
  const repeat = eligible.analyzed > 0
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
      {(repeat || (!hostedDashboard && counts.finished)) && (
        <Button
          size={size}
          aria-haspopup="dialog"
          unavailable={!repeat}
          onClick={() => {
            setQueued(undefined)
            setSelection({ ...scope, reanalyze: true })
          }}
        >
          {messages.inspector.reanalyze}
          {scope.type !== 'sticker' && <span className="sr-only"> {name}</span>}
        </Button>
      )}
      {!counts.finished && (ready || !hostedDashboard) && (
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
          moving={sticker?.moving}
          onQueued={setQueued}
          onClose={() => setSelection(undefined)}
        />
      )}
    </>
  )
}
