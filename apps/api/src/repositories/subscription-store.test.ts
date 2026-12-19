import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { expect, it } from 'vitest'
import { orm } from '../platform/db.js'
import { collections, collectionSubscriptions } from '../platform/schema.js'
import { dockerFixture } from '../testing/docker-fixture.js'
import { testDatabase } from '../testing/test-db.js'
import { createSubscriptionRepository } from './subscription-store.js'

async function fixture() {
  if (process.env.DOCKER_TEST === '1') return dockerFixture('subscriptions_')
  const db = await testDatabase()
  return { db, dispose: () => db.end() }
}

it('stores one subscription per user and collection and retains it when repeated', async () => {
  const { db, dispose } = await fixture()
  try {
    const store = orm(db)
    const [collection] = await store.insert(collections).values({ name: 'Cats' }).returning()
    const { subscribe, unsubscribe } = createSubscriptionRepository(db)
    const user = '4503599627370495'
    await expect(subscribe(user, randomUUID())).resolves.toBeNull()
    await expect(subscribe(user, collection.id)).resolves.toEqual({ name: 'Cats', created: true })
    const first = await store.select().from(collectionSubscriptions)
    expect(first).toMatchObject([{ telegram_user_id: BigInt(user), collection_id: collection.id }])

    await store
      .update(collections)
      .set({ name: 'New Cats' })
      .where(eq(collections.id, collection.id))
    await expect(subscribe(user, collection.id)).resolves.toEqual({
      name: 'New Cats',
      created: false,
    })
    expect(await store.select().from(collectionSubscriptions)).toEqual(first)
    await expect(subscribe('42', collection.id)).resolves.toMatchObject({ created: true })
    expect(await store.select().from(collectionSubscriptions)).toHaveLength(2)
    await expect(unsubscribe(user, collection.id)).resolves.toEqual({
      name: 'New Cats',
      removed: true,
    })
    await expect(unsubscribe(user, collection.id)).resolves.toEqual({
      name: 'New Cats',
      removed: false,
    })
    expect(await store.select().from(collectionSubscriptions)).toMatchObject([
      { telegram_user_id: 42n, collection_id: collection.id },
    ])

    await store.delete(collections).where(eq(collections.id, collection.id))
    expect(await store.select().from(collectionSubscriptions)).toEqual([])
    await expect(subscribe(user, collection.id)).resolves.toBeNull()
  } finally {
    await dispose()
  }
}, 15000)

it.runIf(process.env.DOCKER_TEST === '1')(
  'deduplicates simultaneous Starts in PostgreSQL',
  async () => {
    const { db, dispose } = await dockerFixture('concurrent_subscriptions_')
    try {
      const store = orm(db)
      const [collection] = await store.insert(collections).values({ name: 'Cats' }).returning()
      const { subscribe } = createSubscriptionRepository(db)
      const attempts = await Promise.all([
        subscribe('42', collection.id),
        subscribe('42', collection.id),
      ])
      expect(attempts.filter((attempt) => attempt?.created)).toHaveLength(1)
      expect(await store.select().from(collectionSubscriptions)).toHaveLength(1)
    } finally {
      await dispose()
    }
  },
)
