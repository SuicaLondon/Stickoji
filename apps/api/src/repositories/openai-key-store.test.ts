import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { orm } from '../platform/db.js'
import { openAIKeys, usageEvents } from '../platform/schema.js'
import { dockerFixture } from '../testing/docker-fixture.js'
import { testDatabase } from '../testing/test-db.js'
import { createAuditRepository } from './audit-store.js'
import { createOpenAIKeyRepository } from './openai-key-store.js'

async function setup() {
  if (process.env.DOCKER_TEST === '1') return dockerFixture('openai_keys_')
  const db = await testDatabase()
  return { db, dispose: () => db.end() }
}

let fixture: Awaited<ReturnType<typeof setup>>
beforeEach(async () => {
  fixture = await setup()
}, 15000)
afterEach(async () => fixture.dispose())

const first = {
  id: randomUUID(),
  encrypted: 'sealed-one',
  suffix: 'wxyz',
  priority: 1,
  enabled: true,
}
const second = {
  id: randomUUID(),
  encrypted: 'sealed-two',
  suffix: 'uvwx',
  priority: 2,
  enabled: true,
}

it('orders enabled keys, lets owners test disabled keys and erases deleted ciphertext', async () => {
  const { db } = fixture
  const keys = createOpenAIKeyRepository(db)
  await keys.add(second, () => true)
  await keys.add(first, () => true)
  expect(await keys.candidates()).toEqual([
    { id: first.id, encrypted: first.encrypted },
    { id: second.id, encrypted: second.encrypted },
  ])
  expect(await keys.update(second.id, { priority: 0 })).toBe(true)
  expect((await keys.candidates())?.map(({ id }) => id)).toEqual([second.id, first.id])
  expect(await keys.update(second.id, { enabled: false })).toBe(true)
  expect(await keys.candidates()).toEqual([{ id: first.id, encrypted: first.encrypted }])
  expect(await keys.find(second.id.toUpperCase())).toEqual({
    id: second.id,
    encrypted: second.encrypted,
  })
  await keys.report(second.id, 'invalid', true)
  expect((await keys.list())[0]).toMatchObject({
    enabled: false,
    lastError: 'invalid',
    lastErrorAt: expect.any(String),
  })
  await keys.report(second.id, null, true)
  expect((await keys.list())[0]).toMatchObject({ lastError: null, lastErrorAt: null })
  expect(await keys.remove(second.id)).toBe(true)
  expect(await keys.find(second.id)).toBeUndefined()
  expect(await keys.update(second.id, { enabled: true })).toBe(false)
  expect(await keys.remove(second.id)).toBe(false)
  const [removed] = await orm(db).select().from(openAIKeys).where(eq(openAIKeys.id, second.id))
  expect(removed.encrypted).toBeNull()
  const history = await createAuditRepository(db).list({ targetId: second.id, limit: 10 })
  expect(history.items).toMatchObject([
    { action: 'openai-key.delete' },
    { action: 'openai-key.test', outcome: 'success' },
    { action: 'openai-key.test', outcome: 'failed' },
    { action: 'openai-key.update', changes: { enabled: false } },
    { action: 'openai-key.update', changes: { priority: 0 } },
    { action: 'openai-key.add' },
  ])
  expect(JSON.stringify(history)).not.toMatch(/sealed|uvwx/)
})

it('attributes a pending attempt to its final key and keeps totals after removal', async () => {
  const { db } = fixture
  const keys = createOpenAIKeyRepository(db)
  const store = orm(db)
  const event = { operation: 'agent', model: 'test' } as const
  const [{ id }] = await store
    .insert(usageEvents)
    .values({ ...event, reserved: 17 })
    .returning()
  expect(await keys.candidates()).toBeNull()
  expect(await keys.attribute(id, 'environment')).toBe('assigned')
  await keys.add(first, () => true)
  await keys.add(second, () => true)
  expect(await keys.attribute(id, 'environment')).toBe('unavailable')
  expect(await keys.attribute(id, first.id)).toBe('assigned')
  await keys.report(first.id, 'quota')
  await keys.update(first.id, { enabled: false })
  expect(await keys.attribute(id, first.id)).toBe('inactive')
  expect(await keys.attribute(id, second.id)).toBe('assigned')
  await keys.remove(second.id)
  expect(await keys.attribute(id, second.id)).toBe('inactive')
  expect(await keys.candidates()).toEqual([])
  await store.insert(usageEvents).values({
    ...event,
    key_id: second.id,
    outcome: 'success',
    cost: 10,
    input_tokens: 20,
    output_tokens: 3,
  })
  await store.insert(usageEvents).values({ ...event, outcome: 'success', cost: 99 })
  const summary = await keys.list()
  expect(summary).toMatchObject([
    { id: first.id, calls: 0, reserved: 0, lastError: 'quota' },
    {
      id: second.id,
      deleted: true,
      calls: 2,
      reserved: 17,
      cost: 10,
      inputTokens: 20,
      outputTokens: 3,
    },
  ])
  expect(JSON.stringify(summary)).not.toContain('sealed')
  await store
    .update(usageEvents)
    .set({ outcome: 'uncertain', held: true })
    .where(eq(usageEvents.id, id))
  expect(await keys.attribute(id, first.id)).toBe('unavailable')
  await keys.update(first.id, { enabled: true })
  expect(await keys.attribute(id, first.id)).toBe('unavailable')
  await keys.remove(first.id)
  expect(await keys.candidates()).toEqual([])
  const [attempt] = await store.insert(usageEvents).values(event).returning()
  expect(await keys.attribute(attempt.id, 'environment')).toBe('unavailable')
})
