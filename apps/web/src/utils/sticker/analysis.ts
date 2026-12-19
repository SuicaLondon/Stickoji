import type { Status } from '../../components/ui/status-mark'
import type { Job, Sticker } from '../../types/api'
import { isOpen } from '../queue/jobs'

export const isAnalyzed = (sticker: Sticker | undefined) =>
  sticker !== undefined && sticker.active_revision !== null

// An open job's state wins over the analysis state.
export function stickerStatus(sticker: Sticker, job: Job | undefined): Status {
  if (isOpen(job)) return job.state
  if (isAnalyzed(sticker)) return 'analyzed'
  return 'unanalyzed'
}
