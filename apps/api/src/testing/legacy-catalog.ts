import type { Pool } from 'pg'
import type { createAssets } from '../catalog/assets.js'
import { orm, transaction } from '../platform/db.js'
import { setStickers, stickers, stickerSets } from '../platform/schema.js'
import { enqueue } from '../repositories/job-store.js'

// Populate a disposable catalog with stickers that predate Telegram imports.
export async function seedLegacyCatalog(
  db: Pool,
  assets: Pick<ReturnType<typeof createAssets>, 'stage'>,
  originals: Buffer[],
  options: { name?: string; analyze?: boolean } = {},
) {
  const staged = await Promise.all(originals.map((bytes) => assets.stage(bytes)))
  return transaction(db, async (client) => {
    const store = orm(client)
    let setId: string | null = null
    if (options.name) {
      const [set] = await store
        .insert(stickerSets)
        .values({ name: options.name })
        .returning({ id: stickerSets.id })
      setId = set.id
    }

    const stickerIds: string[] = []
    for (const item of staged) {
      const [sticker] = await store
        .insert(stickers)
        .values(item)
        .onConflictDoUpdate({ target: stickers.digest, set: { digest: item.digest } })
        .returning({ id: stickers.id })
      if (setId) {
        await store.insert(setStickers).values({ set_id: setId, sticker_id: sticker.id })
      }
      if (options.analyze) await enqueue(client, sticker.id)
      stickerIds.push(sticker.id)
    }
    return { setId, stickerIds }
  })
}
