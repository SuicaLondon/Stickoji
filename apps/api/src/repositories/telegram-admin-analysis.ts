import { and, eq, inArray, isNotNull } from 'drizzle-orm'
import type { ReviewScope } from '../contracts/telegram-admin.js'
import type { Pool } from 'pg'
import { orm } from '../platform/db.js'
import {
  jobs,
  revisions,
  setStickers,
  stickerSets,
  stickers,
  telegramStickerFiles,
} from '../platform/schema.js'
import { hostedSticker } from './job-store.js'

export function createAdminAnalysisRepository(db: Pool, hosted: boolean) {
  const store = orm(db)

  async function setName(id: string) {
    const [set] = await store
      .select({ name: stickerSets.name })
      .from(stickerSets)
      .where(eq(stickerSets.id, id))
    return set?.name
  }

  // The same review ID always refers to one immutable proposal and base revision.
  function pending({ setId, stickerId }: ReviewScope) {
    const members =
      setId &&
      store
        .select({ id: setStickers.sticker_id })
        .from(setStickers)
        .where(eq(setStickers.set_id, setId))
    return store
      .select({ reviewId: jobs.id, stickerId: jobs.sticker_id, baseRevisionId: revisions.id })
      .from(jobs)
      .innerJoin(stickers, eq(stickers.id, jobs.sticker_id))
      .innerJoin(revisions, eq(stickers.active_revision, revisions.id))
      .where(
        and(
          eq(jobs.state, 'review'),
          isNotNull(jobs.proposal),
          eq(jobs.base_revision, revisions.id),
          members ? inArray(stickers.id, members) : undefined,
          stickerId ? eq(stickers.id, stickerId) : undefined,
          hosted ? hostedSticker(store) : undefined,
        ),
      )
      .orderBy(jobs.created_at, jobs.id)
  }

  async function comparison(reviewId: string) {
    const [pair] = await store
      .select({
        active: revisions.data,
        proposed: jobs.proposal,
        fileId: telegramStickerFiles.file_id,
      })
      .from(jobs)
      .innerJoin(stickers, eq(jobs.sticker_id, stickers.id))
      .innerJoin(revisions, eq(stickers.active_revision, revisions.id))
      .leftJoin(telegramStickerFiles, eq(telegramStickerFiles.sticker_id, stickers.id))
      .where(
        and(eq(jobs.id, reviewId), eq(jobs.state, 'review'), eq(jobs.base_revision, revisions.id)),
      )
      .orderBy(telegramStickerFiles.file_unique_id)
      .limit(1)
    return pair
  }

  return { setName, pending, comparison }
}
