import { canAnalyzeSticker, hostedStickerAnalysis } from '../../dashboard'
import type { Job, JobAction, Sticker } from '../../types/api'
import { isRetryable } from './jobs'

// The one action a job offers. Its button takes both the label and the request from here, so a
// check of a lost attempt can never ask for a paid retry.
export function jobAction(job: Job, sticker: Sticker | undefined): JobAction | undefined {
  const stalled = hostedStickerAnalysis && job.redeliverable
  // Holding a lost attempt sends nothing, so its sticker no longer needs a Telegram file.
  if (stalled && job.state === 'running') return 'check'
  if (!canAnalyzeSticker(sticker)) return undefined
  if (stalled && job.state === 'queued') return 'resume'
  if (isRetryable(job)) return 'retry'
  return undefined
}
