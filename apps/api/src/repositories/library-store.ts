import { and, desc, eq, gte, sql } from 'drizzle-orm'
import type { Pool } from 'pg'
import type { AdminGrant } from '../contracts/telegram-admin.js'
import { collectionPrefix } from '../catalog/telegram-query.js'
import { DuplicateName, orm, transaction } from '../platform/db.js'
import {
  collections,
  collectionSets,
  overrides,
  revisions,
  setStickers,
  stickers,
  stickerSets,
} from '../platform/schema.js'
import { lockAdminGrant } from './admin-grant.js'
import { recordAudit } from './audit-store.js'
import { syncPage, syncWindow } from './dashboard-sync.js'
import { hasTelegramFile } from './media-store.js'
import { eligibleStickers } from './scope-store.js'

export function createLibraryRepository(db: Pool, grant?: AdminGrant) {
  const store = orm(db)

  function listCollections() {
    const followed = store
      .select({ id: collectionSets.set_id })
      .from(collectionSets)
      .where(eq(collectionSets.collection_id, collections.id))
    const rules = store
      .select({
        rules: sql`json_agg(json_build_object('stickerId', ${overrides.sticker_id}, 'mode', ${overrides.mode}))`,
      })
      .from(overrides)
      .where(eq(overrides.collection_id, collections.id))
    return store
      .select({
        id: collections.id,
        name: collections.name,
        context: collections.context,
        sets: sql<string[]>`array(${followed})`,
        overrides: sql<
          { stickerId: string; mode: 'include' | 'exclude' }[]
        >`coalesce((${rules}), '[]')`,
      })
      .from(collections)
      .orderBy(collections.name)
  }

  function createCollection(name: string) {
    return transaction(db, async (client) => {
      const tx = orm(client)
      await lockAdminGrant(tx, grant)
      // Serialize competing dashboard and bot creations for the same search prefix.
      const prefix = collectionPrefix(name)
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'collection:' + prefix}))`)
      const existing = await tx.select({ name: collections.name }).from(collections)
      if (existing.some((row) => collectionPrefix(row.name) === prefix)) throw new DuplicateName()
      const [collection] = await tx.insert(collections).values({ name }).returning()
      await recordAudit(client, {
        action: 'collection.create',
        targetType: 'collection',
        targetId: collection.id,
      })
      return collection
    })
  }

  function listSets() {
    const members = store
      .select({ id: setStickers.sticker_id })
      .from(setStickers)
      .where(eq(setStickers.set_id, stickerSets.id))
    return store
      .select({
        id: stickerSets.id,
        name: stickerSets.name,
        context: stickerSets.context,
        contextSource: stickerSets.context_source,
        stickers: sql<string[]>`array(${members})`,
      })
      .from(stickerSets)
      .orderBy(stickerSets.name)
  }

  function updateCollectionContext(id: string, context: string) {
    return transaction(db, async (client) => {
      await lockAdminGrant(orm(client), grant)
      const result = await orm(client)
        .update(collections)
        .set({ context })
        .where(eq(collections.id, id))
      if (!result.rowCount) return false
      await recordAudit(client, {
        action: 'collection.context',
        targetType: 'collection',
        targetId: id,
        changes: { cleared: !context },
      })
      return true
    })
  }

  function updateSetContext(id: string, context: string, source: 'pending' | 'manual') {
    return transaction(db, async (client) => {
      await lockAdminGrant(orm(client), grant)
      const result = await orm(client)
        .update(stickerSets)
        .set({ context, context_source: source })
        .where(eq(stickerSets.id, id))
      if (!result.rowCount) return false
      await recordAudit(client, {
        action: 'set.context',
        targetType: 'set',
        targetId: id,
        changes: { source },
      })
      return true
    })
  }

  async function syncStickers(cursor?: string) {
    const window = syncWindow(store, 'stickers', cursor)
    // Tile lettering and local filters only need the published revision.
    const published = store
      .select({ data: revisions.data })
      .from(revisions)
      .where(eq(revisions.id, stickers.active_revision))
      .limit(1)
      .as('published')
    const rows = await store
      .select({
        cursor: window.cursor,
        since: window.since,
        item: {
          id: stickers.id,
          digest: stickers.digest,
          format: stickers.format,
          moving: stickers.moving,
          manual_tags: stickers.manual_tags,
          active_revision: stickers.active_revision,
          text: sql<string>`${published.data}->>'text'`,
          description: sql<string>`${published.data}->>'description'`,
          tags: sql<string[]>`${published.data}->'tags'`,
          telegramBacked: hasTelegramFile(store),
        },
      })
      .from(window)
      .leftJoin(stickers, gte(stickers.sync_xid, window.since))
      .leftJoinLateral(published, sql`true`)
      .orderBy(stickers.id)
    const page = syncPage(rows)
    const items = page.items.map(({ text, description, tags, ...sticker }) => {
      if (!sticker.active_revision) return sticker
      return { ...sticker, summary: { text, description, tags } }
    })
    return { ...page, items }
  }

  function changeMembership(
    collectionId: string,
    changes:
      | { setId: string; follow: boolean }
      | { stickerId: string; mode: 'include' | 'exclude' | 'inherit' },
    apply: (tx: typeof store) => Promise<{ rowCount: number | null }>,
  ) {
    return transaction(db, async (client) => {
      const tx = orm(client)
      await lockAdminGrant(tx, grant)
      const { rowCount } = await apply(tx)
      await recordAudit(client, {
        action: 'collection.membership',
        targetType: 'collection',
        targetId: collectionId,
        changes,
        ...(!rowCount && { outcome: 'skipped' }),
      })
    })
  }

  function followSet(collectionId: string, setId: string) {
    return changeMembership(collectionId, { setId, follow: true }, (tx) =>
      tx
        .insert(collectionSets)
        .values({ collection_id: collectionId, set_id: setId })
        .onConflictDoNothing(),
    )
  }

  function unfollowSet(collectionId: string, setId: string) {
    return changeMembership(collectionId, { setId, follow: false }, (tx) =>
      tx
        .delete(collectionSets)
        .where(
          and(eq(collectionSets.collection_id, collectionId), eq(collectionSets.set_id, setId)),
        ),
    )
  }

  function setOverride(collectionId: string, stickerId: string, mode: 'include' | 'exclude') {
    return changeMembership(collectionId, { stickerId, mode }, (tx) =>
      tx
        .insert(overrides)
        .values({ collection_id: collectionId, sticker_id: stickerId, mode })
        .onConflictDoUpdate({
          target: [overrides.collection_id, overrides.sticker_id],
          set: { mode },
        }),
    )
  }

  function removeOverride(collectionId: string, stickerId: string) {
    return changeMembership(collectionId, { stickerId, mode: 'inherit' }, (tx) =>
      tx
        .delete(overrides)
        .where(and(eq(overrides.collection_id, collectionId), eq(overrides.sticker_id, stickerId))),
    )
  }

  // Correlate the same membership rules with each collection in one read, including empty ones.
  function listScopes() {
    const members = eligibleStickers(store, sql`(${collections.id})`).orderBy(
      ({ stickerId }) => stickerId,
    )
    return store
      .select({ collectionId: collections.id, stickerIds: sql<string[]>`array(${members})` })
      .from(collections)
      .orderBy(collections.name)
  }

  // Includes unanalyzed stickers alongside ones already available to search.
  async function listEligibleStickerIds(collectionIds: string[]) {
    const eligible = eligibleStickers(store, collectionIds).as('eligible')
    const rows = await store
      .select({ id: eligible.stickerId })
      .from(eligible)
      .orderBy(eligible.stickerId)
    return rows.map(({ id }) => id)
  }

  function setTags(id: string, tags: string[]) {
    return transaction(db, async (client) => {
      await lockAdminGrant(orm(client), grant)
      const [sticker] = await orm(client)
        .update(stickers)
        .set({ manual_tags: tags })
        .where(eq(stickers.id, id))
        .returning()
      if (sticker)
        await recordAudit(client, {
          action: 'sticker.tags',
          targetType: 'sticker',
          targetId: id,
          changes: { tagCount: tags.length },
        })
      return sticker
    })
  }

  function history(stickerId: string) {
    return store
      .select({
        id: revisions.id,
        created_at: revisions.created_at,
        model: revisions.model,
        prompt_version: revisions.prompt_version,
        data: revisions.data,
        embedding_model: revisions.embedding_model,
        active: sql<boolean>`${revisions.id} = ${stickers.active_revision}`,
      })
      .from(revisions)
      .innerJoin(stickers, eq(stickers.id, revisions.sticker_id))
      .where(eq(revisions.sticker_id, stickerId))
      .orderBy(desc(revisions.created_at), revisions.id)
  }

  return {
    listCollections,
    createCollection,
    listSets,
    updateCollectionContext,
    updateSetContext,
    listStickers: async () => (await syncStickers()).items,
    syncStickers,
    followSet,
    unfollowSet,
    setOverride,
    removeOverride,
    listScopes,
    listEligibleStickerIds,
    setTags,
    history,
  }
}
