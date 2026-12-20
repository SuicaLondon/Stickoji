import type { Status } from '../../components/ui/status-mark'
import { canAnalyzeSticker, hostedStickerAnalysis } from '../../dashboard'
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
  // Keep catalog totals intact while limiting online actions to supported media.
  hosted?: { supported: number; ready: number; analyzed: number }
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

// Each sticker and its place in the catalog, so a scope's stickers can be looked up by ID.
export type StickerIndex = Map<string, { sticker: Sticker; position: number }>

export const indexStickers = (stickers: Sticker[]): StickerIndex =>
  new Map(stickers.map((sticker, position) => [sticker.id, { sticker, position }]))

// Only collection requests use collection membership. The stickers keep their catalog order.
export function coveredStickers(
  { type, id }: AnalysisScope,
  { stickers, sets, scopes }: Pick<Catalog, 'stickers' | 'sets' | 'scopes'>,
  index: StickerIndex = indexStickers(stickers),
): Sticker[] {
  let ids: Iterable<string> = [id]
  if (type === 'collection') ids = scopes.get(id) ?? []
  if (type === 'set') ids = new Set(sets.find((set) => set.id === id)?.stickers)
  return [...ids]
    .flatMap((member) => index.get(member) ?? [])
    .sort((a, b) => a.position - b.position)
    .map(({ sticker }) => sticker)
}

// The API checks eligibility again when the owner previews and confirms.
export function countAnalysis(stickers: Sticker[], jobs: Map<string, Job>): AnalysisCounts {
  const counts = { analyzed: 0, queued: 0, failed: 0, ready: 0 }
  const hosted = { supported: 0, ready: 0, analyzed: 0 }
  for (const sticker of stickers) {
    const status = stickerStatus(sticker, jobs.get(sticker.id))
    counts[partOf[status]] += 1
    if (!hostedStickerAnalysis || !canAnalyzeSticker(sticker)) continue
    hosted.supported += 1
    if (status === 'unanalyzed') hosted.ready += 1
    if (status === 'analyzed') hosted.analyzed += 1
  }
  const total = stickers.length
  return {
    ...counts,
    total,
    finished: total > 0 && stickers.every(isAnalyzed),
    ...(hostedStickerAnalysis && { hosted }),
  }
}
