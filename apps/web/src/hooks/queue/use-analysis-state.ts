import type { Sticker } from '../../types/api'
import {
  countAnalysis,
  coveredStickers,
  type AnalysisScope,
} from '../../utils/queue/analysis-counts'
import { latestJobs } from '../../utils/queue/jobs'
import { stickerStatus } from '../../utils/sticker/analysis'
import { useMembership } from '../collections/use-membership'
import { useStickers } from '../sticker/use-stickers'
import { useJobs } from './use-jobs'

// Where analysis stands at every level. `countsOf` covers what an analysis request for the
// collection, sticker set or sticker would cover, and `tally` any list of stickers. Both stay
// unknown until everything they need has loaded.
export function useAnalysisState() {
  const { sets, scopes, known } = useMembership({ refetchOnMount: false })
  const stickers = useStickers()
  const jobs = useJobs()
  const latest = latestJobs(jobs.data)
  const tally = (list: Sticker[]) => {
    if (!jobs.data) return undefined
    return countAnalysis(list, latest)
  }
  return {
    tally,
    countsOf: (scope: AnalysisScope) => {
      if (!known || !stickers.data) return undefined
      return tally(coveredStickers(scope, { sets, scopes, stickers: stickers.data }))
    },
    statusOf: (sticker: Sticker) => stickerStatus(sticker, latest.get(sticker.id)),
  }
}

export type AnalysisState = ReturnType<typeof useAnalysisState>
