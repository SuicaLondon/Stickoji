import { isDeepStrictEqual } from 'node:util'
import { and, eq, exists, inArray, ne, sql } from 'drizzle-orm'
import type { Pool } from 'pg'
import type { AdminGrant, CollectionImpact, Target } from '../contracts/telegram-admin.js'
import { orm, transaction } from '../platform/db.js'
import {
  collectionCharacters,
  collectionSets,
  collectionSubscriptions,
  collections,
  overrides,
  revisions,
  setStickers,
  stickerSets,
  stickers,
  telegramStickerFiles,
} from '../platform/schema.js'
import { lockAdminGrant } from './admin-grant.js'
import { recordAudit } from './audit-store.js'
import { eligibleStickers } from './scope-store.js'

type Store = ReturnType<typeof orm>

async function impact(store: Store, id: string) {
  const links = eq(collectionSets.collection_id, id)
  const rules = eq(overrides.collection_id, id)
  const subscriptions = eq(collectionSubscriptions.collection_id, id)
  const characters = eq(collectionCharacters.collectionId, id)
  const eligible = eligibleStickers(store, [id]).as('eligible')

  // Compare ordered identities as well as totals. Subscriber IDs and context stay in PostgreSQL.
  const setIds = store
    .select({ id: collectionSets.set_id })
    .from(collectionSets)
    .where(links)
    .orderBy(collectionSets.set_id)
  const stickerIds = store
    .select({ id: eligible.stickerId })
    .from(eligible)
    .orderBy(eligible.stickerId)
  const modes = store
    .select({ rule: sql`jsonb_build_array(${overrides.sticker_id}, ${overrides.mode})` })
    .from(overrides)
    .where(rules)
    .orderBy(overrides.sticker_id)
  const subscriberIds = store
    .select({ id: collectionSubscriptions.telegram_user_id })
    .from(collectionSubscriptions)
    .where(subscriptions)
    .orderBy(collectionSubscriptions.telegram_user_id)
  const characterIds = store
    .select({ id: collectionCharacters.characterId })
    .from(collectionCharacters)
    .where(characters)
    .orderBy(collectionCharacters.characterId)
  const fingerprint = sql<string>`encode(sha256(convert_to(jsonb_build_array(
    ${collections.id}, ${collections.context}, array(${setIds}), array(${stickerIds}),
    array(${modes}), array(${subscriberIds}), array(${characterIds})
  )::text, 'UTF8')), 'hex')`
  const [summary] = await store
    .select({
      name: collections.name,
      hasContext: ne(collections.context, '').mapWith(Boolean),
      sets: store.$count(collectionSets, links),
      stickers: store.$count(eligible),
      rules: store.$count(overrides, rules),
      subscriptions: store.$count(collectionSubscriptions, subscriptions),
      characters: store.$count(collectionCharacters, characters),
      fingerprint,
    })
    .from(collections)
    .where(eq(collections.id, id))
  return summary
}

export function createAdminCatalogRepository(db: Pool) {
  const store = orm(db)

  function removeCollection(id: string, expected: CollectionImpact, grant?: AdminGrant) {
    return transaction(db, async (client) => {
      const tx = orm(client)
      // Concurrent removals of links after the recount must abort this delete.
      await tx.execute(sql`set transaction isolation level repeatable read`)
      await lockAdminGrant(tx, grant)
      const [locked] = await tx
        .select({ id: collections.id })
        .from(collections)
        .where(eq(collections.id, id))
        .for('update')
      if (!locked) return 'missing'
      const current = await impact(tx, id)
      if (!isDeepStrictEqual(current, expected)) return 'changed'
      await tx.delete(collectionSets).where(eq(collectionSets.collection_id, id))
      await tx.delete(overrides).where(eq(overrides.collection_id, id))
      // Only subscriptions and character links cascade with the collection.
      await tx.delete(collections).where(eq(collections.id, id))
      await recordAudit(client, {
        action: 'collection.delete',
        targetType: 'collection',
        targetId: id,
        changes: {
          hasContext: current.hasContext,
          sets: current.sets,
          stickers: current.stickers,
          rules: current.rules,
          subscriptions: current.subscriptions,
          characters: current.characters,
        },
      })
      return 'deleted'
    })
  }

  function collectionRows(target?: Target) {
    const links = store.select({ id: collectionSets.set_id }).from(collectionSets)
    const own = eq(collectionSets.collection_id, collections.id)
    let linked = sql<boolean>`false`
    if (target?.kind === 'set')
      linked = exists(links.where(and(own, eq(collectionSets.set_id, target.id)))).mapWith(Boolean)
    if (target?.kind === 'sticker')
      linked = exists(
        links
          .innerJoin(setStickers, eq(setStickers.set_id, collectionSets.set_id))
          .where(and(own, eq(setStickers.sticker_id, target.id))),
      ).mapWith(Boolean)
    return store
      .select({ id: collections.id, name: collections.name, linked, mode: overrides.mode })
      .from(collections)
      .leftJoin(
        overrides,
        target?.kind === 'sticker'
          ? and(eq(overrides.collection_id, collections.id), eq(overrides.sticker_id, target.id))
          : sql`false`,
      )
  }

  function listSets(offset: number, limit: number, collectionId?: string) {
    const linked = store
      .select({ id: collectionSets.set_id })
      .from(collectionSets)
      .where(collectionId ? eq(collectionSets.collection_id, collectionId) : undefined)
    const included = inArray(stickerSets.id, linked).mapWith(Boolean)
    return store
      .select({ id: stickerSets.id, name: stickerSets.name, included })
      .from(stickerSets)
      .orderBy(stickerSets.name)
      .limit(limit)
      .offset(offset)
  }

  function listStickers(
    offset: number,
    limit: number,
    scope: { setId?: string; collectionId?: string },
  ) {
    const { setId, collectionId } = scope
    const members = store
      .select({ id: setStickers.sticker_id })
      .from(setStickers)
      .where(setId ? eq(setStickers.set_id, setId) : undefined)
    return store
      .select({
        id: stickers.id,
        format: stickers.format,
        analysis: revisions.data,
      })
      .from(stickers)
      .leftJoin(revisions, eq(stickers.active_revision, revisions.id))
      .where(
        and(
          setId ? inArray(stickers.id, members) : undefined,
          collectionId ? inArray(stickers.id, eligibleStickers(store, [collectionId])) : undefined,
        ),
      )
      .orderBy(stickers.id)
      .limit(limit)
      .offset(offset)
  }

  async function sticker(id: string) {
    const [item] = await store
      .select({
        id: stickers.id,
        format: stickers.format,
        analysis: revisions.data,
        fileId: telegramStickerFiles.file_id,
      })
      .from(stickers)
      .leftJoin(revisions, eq(stickers.active_revision, revisions.id))
      .leftJoin(telegramStickerFiles, eq(telegramStickerFiles.sticker_id, stickers.id))
      .where(eq(stickers.id, id))
      .orderBy(telegramStickerFiles.file_unique_id)
      .limit(1)
    return item
  }

  async function set(id: string) {
    const [item] = await store
      .select({
        name: stickerSets.name,
        stickers: store.$count(setStickers, eq(setStickers.set_id, id)),
        collections: store.$count(collectionSets, eq(collectionSets.set_id, id)),
      })
      .from(stickerSets)
      .where(eq(stickerSets.id, id))
    return item
  }

  return {
    listCollections: (offset: number, limit: number, target?: Target) =>
      collectionRows(target).orderBy(collections.name).limit(limit).offset(offset),
    async membership(collectionId: string, target: Target) {
      const [row] = await collectionRows(target).where(eq(collections.id, collectionId))
      return row
    },
    listSets,
    listStickers,
    sticker,
    set,
    async summary(id: string) {
      const [row] = await store
        .select({
          name: collections.name,
          sets: store.$count(collectionSets, eq(collectionSets.collection_id, id)),
          rules: store.$count(overrides, eq(overrides.collection_id, id)),
          stickers: store.$count(eligibleStickers(store, [id]).as('eligible')),
        })
        .from(collections)
        .where(eq(collections.id, id))
      return row
    },
    impact: (id: string) => impact(store, id),
    removeCollection,
  }
}
