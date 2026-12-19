import { and, eq, isNotNull } from 'drizzle-orm'
import type { Pool } from 'pg'
import { orm, transaction } from '../platform/db.js'
import { collections, collectionSubscriptions } from '../platform/schema.js'

export function createSubscriptionRepository(db: Pool) {
  async function listCollections(userId: number) {
    return orm(db)
      .select({
        id: collections.id,
        name: collections.name,
        subscribed: isNotNull(collectionSubscriptions.collection_id).mapWith(Boolean),
      })
      .from(collections)
      .leftJoin(
        collectionSubscriptions,
        and(
          eq(collectionSubscriptions.collection_id, collections.id),
          eq(collectionSubscriptions.telegram_user_id, BigInt(userId)),
        ),
      )
      .orderBy(collections.name)
  }

  async function lockCollection(store: ReturnType<typeof orm>, collectionId: string) {
    const [collection] = await store
      .select({ name: collections.name })
      .from(collections)
      .where(eq(collections.id, collectionId))
      .for('key share')
    return collection
  }

  function subscribe(telegramUserId: string, collectionId: string) {
    return transaction(db, async (client) => {
      const store = orm(client)
      const collection = await lockCollection(store, collectionId)
      if (!collection) return null

      const [inserted] = await store
        .insert(collectionSubscriptions)
        .values({ telegram_user_id: BigInt(telegramUserId), collection_id: collectionId })
        .onConflictDoNothing()
        .returning({ collectionId: collectionSubscriptions.collection_id })
      return { name: collection.name, created: inserted !== undefined }
    })
  }

  function unsubscribe(telegramUserId: string, collectionId: string) {
    return transaction(db, async (client) => {
      const store = orm(client)
      const collection = await lockCollection(store, collectionId)
      if (!collection) return null

      const [removed] = await store
        .delete(collectionSubscriptions)
        .where(
          and(
            eq(collectionSubscriptions.telegram_user_id, BigInt(telegramUserId)),
            eq(collectionSubscriptions.collection_id, collectionId),
          ),
        )
        .returning({ collectionId: collectionSubscriptions.collection_id })
      return { name: collection.name, removed: removed !== undefined }
    })
  }

  return { listCollections, subscribe, unsubscribe }
}
