import { and, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import type { Pool } from 'pg'
import type { StagedTelegramSticker } from '../catalog/telegram-source.js'
import { orm } from '../platform/db.js'
import { previews, stickers, telegramStickerFiles } from '../platform/schema.js'
import { visibleTelegramPreview } from './import-store.js'

export function hasTelegramFile(store: ReturnType<typeof orm>) {
  // A single indexed lookup per changed sticker avoids hashing every Telegram file
  // when the change set is small or empty.
  return isNotNull(
    store
      .select({ id: telegramStickerFiles.sticker_id })
      .from(telegramStickerFiles)
      .where(eq(telegramStickerFiles.sticker_id, stickers.id))
      .limit(1),
  )
}

function createPublishedFileLookup(db: Pool) {
  const store = orm(db)
  return async function publishedFile(digest: string) {
    const [file] = await store
      .select({ id: telegramStickerFiles.file_id })
      .from(stickers)
      .leftJoin(telegramStickerFiles, eq(telegramStickerFiles.sticker_id, stickers.id))
      .where(eq(stickers.digest, digest))
      .orderBy(telegramStickerFiles.file_unique_id)
      .limit(1)
    return file?.id
  }
}

export function createFileLookup(db: Pool) {
  const store = orm(db)
  const publishedFile = createPublishedFileLookup(db)

  return async function findFileId(digest: string, scope?: string) {
    const published = await publishedFile(digest)
    if (published) return published

    // Before confirmation only the preview samples have a verified digest.
    const samples = sql<StagedTelegramSticker[]>`${previews.telegram_set}->'samples'`
    const [preview] = await store
      .select({ samples })
      .from(previews)
      .where(
        and(
          isNull(previews.confirmation),
          visibleTelegramPreview(scope),
          sql`${samples} @> ${JSON.stringify([{ digest }])}::jsonb`,
        ),
      )
      .orderBy(desc(previews.created_at))
      .limit(1)
    const sample = preview?.samples.find((item) => item.digest === digest)
    if (sample) return sample.fileId
    // Confirmation may have published the file between the two reads.
    // Null denotes a legacy sticker, undefined an unknown digest.
    return publishedFile(digest)
  }
}
