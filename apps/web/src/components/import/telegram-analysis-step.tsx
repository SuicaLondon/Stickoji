import { hostedStickerAnalysis } from '../../dashboard'
import { useI18n } from '../../hooks/app/use-i18n'
import type { TelegramImported } from '../../hooks/import/use-telegram-import'
import { useStickerJobs } from '../../hooks/queue/use-jobs'
import type { Job } from '../../types/api'
import { isOpen, isPending } from '../../utils/queue/jobs'
import { LiveIndicator } from '../queue/live-indicator'
import { ProgressStep, type StepState } from '../ui/progress-step'
import { TelegramJobs } from './telegram-jobs'

// A saved set queued nothing now; its receipt repeats the first import's count.
function newJobs({ preview, receipt }: TelegramImported) {
  if (preview.alreadyImported) return 0
  return receipt.queued
}

// Waiting or running work keeps the step active, and paused, held or failed work needs a hand.
// Without any jobs the step was skipped, unless the new ones are still loading.
function stepState(jobs: Job[] | undefined, queued: number): StepState {
  if (jobs === undefined || jobs.length === 0) {
    if (queued > 0) return 'active'
    return 'skipped'
  }
  if (jobs.some(isPending)) return 'active'
  if (jobs.some(isOpen)) return 'attention'
  return 'done'
}

export function TelegramAnalysisStep({ imported }: { imported: TelegramImported }) {
  const { messages, t } = useI18n()
  const m = messages.import.telegram
  const { stickerIds } = imported.receipt
  const jobs = useStickerJobs(stickerIds)
  const queued = newJobs(imported)
  const state = stepState(jobs, queued)
  let reason = null
  if (queued === 0 && !jobs?.length) {
    if (!hostedStickerAnalysis) reason = m.analysisReady
    if (imported.preview.alreadyImported) reason = m.queueReuse
  }
  return (
    <ProgressStep
      state={state}
      title={m.stepAnalysis}
      description={t(m.jobsQueued, { count: queued })}
      aside={!hostedStickerAnalysis && state === 'active' && <LiveIndicator />}
    >
      {reason && <p className="text-small text-muted">{reason}</p>}
      {jobs !== undefined && jobs.length > 0 && (
        <TelegramJobs jobs={jobs} name={imported.preview.name} />
      )}
    </ProgressStep>
  )
}
