import { useMemo } from 'react'
import type { Sticker } from '../../types/api'
import {
  countAnalysis,
  coveredStickers,
  indexStickers,
  type AnalysisCounts,
  type AnalysisScope,
} from '../../utils/queue/analysis-counts'
import { latestJobs } from '../../utils/queue/jobs'
import { stickerStatus } from '../../utils/sticker/analysis'
import { useMembership } from '../collections/use-membership'
import { useStickers } from '../sticker/use-stickers'
import { useJobs } from './use-jobs'

// Where analysis stands at every level. `countsOf` covers what an analysis request for the
// collection, sticker set or sticker would cover, and `tally` any list of stickers. Both stay
// unknown until everything they need has loaded. The state keeps its identity until the jobs,
// stickers or membership change, and counts each scope at most once in between.
export function useAnalysisState() {
  const { sets, scopes, known } = useMembership({ refetchOnMount: false })
  const stickers = useStickers().data
  const jobs = useJobs().data
  return useMemo(() => {
    const latest = latestJobs(jobs)
    const index = stickers && indexStickers(stickers)
    const counted = new Map<string, AnalysisCounts | undefined>()
    const tally = (list: Sticker[]) => {
      if (!jobs) return undefined
      return countAnalysis(list, latest)
    }
    return {
      tally,
      countsOf: (scope: AnalysisScope) => {
        if (!known || !stickers) return undefined
        const key = `${scope.type}:${scope.id}`
        if (!counted.has(key))
          counted.set(key, tally(coveredStickers(scope, { sets, scopes, stickers }, index)))
        return counted.get(key)
      },
      statusOf: (sticker: Sticker) => stickerStatus(sticker, latest.get(sticker.id)),
      // The newest job of a sticker, open or finished.
      jobOf: (stickerId: string) => latest.get(stickerId),
    }
  }, [jobs, stickers, sets, scopes, known])
}

export type AnalysisState = ReturnType<typeof useAnalysisState>
