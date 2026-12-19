import { z } from 'zod'

export const telegramPreviewRequest = z.object({ link: z.string().trim().min(1).max(256) })

const sampleSchema = z.object({
  digest: z.string().regex(/^[0-9a-f]{64}$/),
  format: z.string(),
  moving: z.boolean(),
})

export const telegramPreviewSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  stickerCount: z.int().nonnegative(),
  samples: z.array(sampleSchema),
  alreadyImported: z.boolean(),
  analysisEnabled: z.boolean(),
})

export const telegramConfirmRequest = z.object({ id: z.uuid() })
export const telegramConfirmSchema = z.object({
  setId: z.uuid(),
  stickerIds: z.array(z.uuid()),
  queued: z.int().nonnegative(),
})

export type TelegramImportPreview = z.output<typeof telegramPreviewSchema>
export type TelegramImportReceipt = z.output<typeof telegramConfirmSchema>
export type TelegramImportFailure = 'invalid-link' | 'not-found' | 'conflict' | 'upstream'
