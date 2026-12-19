import { z } from 'zod'

export const analysisScope = z.object({
  type: z.enum(['collection', 'set', 'sticker']),
  id: z.uuid(),
  reanalyze: z.boolean().optional(),
})
const selection = {
  stickerIds: z.array(z.uuid()),
  revisionIds: z.record(z.uuid(), z.uuid()).optional(),
}
export const analysisBatchConfirm = analysisScope
  .extend(selection)
  .refine(
    ({ reanalyze, stickerIds, revisionIds }) =>
      !reanalyze || stickerIds.every((id) => revisionIds?.[id] !== undefined),
    'Reanalysis requires the revision IDs from the preview.',
  )
export type AnalysisConfirmation = z.infer<typeof analysisBatchConfirm>

export function validHostedSelection({ type, id, stickerIds }: AnalysisConfirmation) {
  if (type === 'sticker') return stickerIds.length === 1 && stickerIds[0] === id
  return stickerIds.length > 0
}

export const analysisBatchPreview = z.object({
  ...selection,
  estimatedMicros: z.int().nonnegative(),
})
export type AnalysisScope = z.infer<typeof analysisScope>
