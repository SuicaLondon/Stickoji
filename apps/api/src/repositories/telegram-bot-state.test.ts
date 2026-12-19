import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import type { ImportState, SearchInput } from '../contracts/telegram-state.js'
import { orm } from '../platform/db.js'
import { telegramBotState as entries } from '../platform/schema.js'
import { dockerFixture } from '../testing/docker-fixture.js'
import { testDatabase } from '../testing/test-db.js'
import { createTelegramBotState } from './telegram-bot-state.js'

async function setup() {
  if (process.env.DOCKER_TEST === '1') return dockerFixture('telegram_state_')
  const db = await testDatabase()
  return { db, dispose: () => db.end() }
}

let fixture: Awaited<ReturnType<typeof setup>>
beforeAll(async () => {
  fixture = await setup()
}, 15_000)
beforeEach(async () => {
  await orm(fixture.db).delete(entries)
})
afterAll(async () => fixture?.dispose())

const state = () => createTelegramBotState(fixture.db, 'synthetic-server-secret')
const search: SearchInput = {
  mode: 'ask',
  query: 'private request',
  clues: { subject: 'private subject', motion: 'animated' },
}
const prompt: ImportState = {
  sender: { chatId: 12345, updateId: 2, grant: { userId: '12345', grantId: 'synthetic-grant' } },
  stage: 'waiting',
  messageId: 3,
  collection: { id: 'one', name: 'Private collection' },
}

it('persists private prompts across requests and consumes buttons only once per sender', async () => {
  const owner = 12345
  await state().imports.save(prompt)
  await state().memory.remember(owner, 'search:ask:secret', search)
  await state().memory.remember(owner, 'reply:7', search)
  const rows = await orm(fixture.db).select().from(entries)
  expect(JSON.stringify(rows)).not.toMatch(/private|synthetic-grant|search:ask:secret|reply:7/i)
  expect(rows.every(({ owner }) => owner !== '12345')).toBe(true)
  expect(await state().memory.take(2, 'search:ask:secret')).toBeUndefined()
  const answers = await Promise.all([
    state().memory.take(owner, 'search:ask:secret'),
    state().memory.take(owner, 'search:ask:secret'),
  ])
  expect(answers.filter(Boolean)).toEqual([search])
  expect(await state().memory.reply(owner, 7)).toEqual(search)
  expect(await state().memory.reply(owner, 7)).toEqual(search)
  await state().memory.clear(owner)
  expect(await state().memory.reply(owner, 7)).toBeUndefined()
  expect((await state().imports.find(owner))?.state).toEqual(prompt)
  expect(await state().imports.find(2)).toBeUndefined()
})

it('allows one importer to claim a prompt and rejects overwritten prompts', async () => {
  const owner = prompt.sender.chatId
  await state().imports.save(prompt)
  const stale = await state().imports.find(owner)
  await state().imports.save(prompt)
  expect(await stale?.claim()).toBe(false)
  const first = await state().imports.find(owner)
  const second = await state().imports.find(owner)
  expect(await first?.claim()).toBe(true)
  expect(await second?.claim()).toBe(false)
  expect(await state().imports.find(owner)).toBeUndefined()
})

it('bounds history independently for each sender', async () => {
  const store = orm(fixture.db)
  const { memory } = state()
  await memory.remember(2, 'reply:1', search)
  for (let id = 1; id <= 33; id++) await memory.remember(1, 'reply:' + id, search)
  expect(await memory.reply(1, 1)).toBeUndefined()
  expect(await memory.reply(1, 33)).toEqual(search)
  expect(await memory.reply(2, 1)).toEqual(search)
  await memory.clear(2)
  expect(await store.select().from(entries)).toHaveLength(32)
})

it('rejects expired, swapped or unreadable prompts', async () => {
  const store = orm(fixture.db)
  const { memory, imports } = state()
  await memory.remember(1, 'reply:1', search)
  const [source] = await store.select().from(entries)
  await memory.remember(2, 'reply:1', search)
  await store.update(entries).set({ value: source.value })
  expect(await memory.reply(1, 1)).toEqual(search)
  expect(await memory.reply(2, 1)).toBeUndefined()
  await imports.save(prompt)
  await memory.remember(2, 'retry:one', search)
  await store.update(entries).set({ expiresAt: new Date(0) })
  expect(await imports.find(prompt.sender.chatId)).toBeUndefined()
  expect(await memory.take(2, 'retry:one')).toBeUndefined()
  await store.update(entries).set({ value: 'invalid', expiresAt: new Date(Date.now() + 60_000) })
  expect(await memory.take(2, 'retry:one')).toBeUndefined()
  expect(await imports.find(prompt.sender.chatId)).toBeUndefined()
})
