import { and, desc, eq, inArray, isNull, ne, type SQLWrapper } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import type { Pool } from 'pg'
import { orm } from '../platform/db.js'
import {
  collections,
  collectionSets,
  collectionSubscriptions,
  overrides,
  setStickers,
  telegramStickerFiles,
} from '../platform/schema.js'

type Store = ReturnType<typeof orm>

function subscribedIds(store: Store, userId: number, ids: string[]) {
  return store
    .select({ id: collectionSubscriptions.collection_id })
    .from(collectionSubscriptions)
    .where(
      and(
        eq(collectionSubscriptions.telegram_user_id, BigInt(userId)),
        inArray(collectionSubscriptions.collection_id, ids),
      ),
    )
}

export function telegramCandidates(store: Store, userId: number, ids: string[]) {
  const eligible = eligibleStickers(store, subscribedIds(store, userId, ids)).as('eligible')
  return store
    .selectDistinctOn([telegramStickerFiles.sticker_id], {
      stickerId: telegramStickerFiles.sticker_id,
      fileId: telegramStickerFiles.file_id,
    })
    .from(telegramStickerFiles)
    .innerJoin(eligible, eq(eligible.stickerId, telegramStickerFiles.sticker_id))
    .orderBy(telegramStickerFiles.sticker_id, telegramStickerFiles.file_unique_id)
}

// Exclude within each collection so another selected collection can still supply the sticker.
export function eligibleStickers(
  store: ReturnType<typeof orm>,
  collectionIds: string[] | SQLWrapper,
) {
  const members = store
    .select({ collectionId: collectionSets.collection_id, stickerId: setStickers.sticker_id })
    .from(collectionSets)
    .innerJoin(setStickers, eq(setStickers.set_id, collectionSets.set_id))
    .where(inArray(collectionSets.collection_id, collectionIds))
    .unionAll(
      store
        .select({ collectionId: overrides.collection_id, stickerId: overrides.sticker_id })
        .from(overrides)
        .where(and(inArray(overrides.collection_id, collectionIds), eq(overrides.mode, 'include'))),
    )
    .as('members')
  const exclusion = alias(overrides, 'exclusion')
  return store
    .selectDistinct({ stickerId: members.stickerId })
    .from(members)
    .leftJoin(
      exclusion,
      and(
        eq(exclusion.collection_id, members.collectionId),
        eq(exclusion.sticker_id, members.stickerId),
        eq(exclusion.mode, 'exclude'),
      ),
    )
    .where(isNull(exclusion.sticker_id))
}

export function collectionHints(db: Pool, ids: string[], userId?: number) {
  const store = orm(db)
  let scope: string[] | SQLWrapper = ids
  if (userId !== undefined) scope = subscribedIds(store, userId, ids)
  return store
    .select({ name: collections.name, context: collections.context })
    .from(collections)
    .where(inArray(collections.id, scope))
    .orderBy(desc(ne(collections.context, '')), collections.name)
    .limit(8)
}
