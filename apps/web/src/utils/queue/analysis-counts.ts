import type { Status } from '../../components/ui/status-mark'
import type { Job, PostBody, Sticker } from '../../types/api'
import { type Catalog } from '../collections/scopes'
import { isAnalyzed, stickerStatus } from '../sticker/analysis'

// A collection, a sticker set or one sticker, as the analysis endpoints name it.
export type AnalysisScope = PostBody<'/analysis/preview'>

// Where stickers stand, in the order the interface lists them.
export const analysisParts = ['analyzed', 'queued', 'failed', 'ready'] as const
export type AnalysisPart = (typeof analysisParts)[number]

export type AnalysisCounts = Record<AnalysisPart, number> & {
  total: number
  // Every sticker has an analysis, so there is nothing left to start.
  finished: boolean
}

// Paused and held jobs still sit in the queue. A failed one waits there for a retry.
const partOf: Record<Status, AnalysisPart> = {
  analyzed: 'analyzed',
  completed: 'analyzed',
  queued: 'queued',
  running: 'queued',
  paused: 'queued',
  held: 'queued',
  review: 'analyzed',
  failed: 'failed',
  unanalyzed: 'ready',
}

// Only collection requests use collection membership.
export function coveredStickers(
  { type, id }: AnalysisScope,
  { stickers, sets, scopes }: Pick<Catalog, 'stickers' | 'sets' | 'scopes'>,
): Sticker[] {
  if (type === 'collection') return stickers.filter((sticker) => scopes.get(id)?.has(sticker.id))
  if (type === 'sticker') return stickers.filter((sticker) => sticker.id === id)
  const members = new Set(sets.find((set) => set.id === id)?.stickers)
  return stickers.filter((sticker) => members.has(sticker.id))
}

// How many stickers are in each state. For covered stickers, `ready` matches what the API would
// queue now. It is for display: the API decides again when the admin previews and confirms.
export function countAnalysis(stickers: Sticker[], jobs: Map<string, Job>): AnalysisCounts {
  const counts = { analyzed: 0, queued: 0, failed: 0, ready: 0 }
  for (const sticker of stickers) counts[partOf[stickerStatus(sticker, jobs.get(sticker.id))]] += 1
  const total = stickers.length
  return { ...counts, total, finished: total > 0 && stickers.every(isAnalyzed) }
}
