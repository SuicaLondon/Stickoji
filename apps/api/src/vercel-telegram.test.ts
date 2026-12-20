import { randomBytes } from 'node:crypto'
import { eq } from 'drizzle-orm'
import type { Pool } from 'pg'
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest'
import { orm } from './platform/db.js'
import * as database from './platform/database-check.js'
import { openAIRequest } from './platform/openai/client.js'
import { provider } from './platform/provider.js'
import {
  auditLog,
  collections,
  collectionSets,
  collectionSubscriptions,
  jobs,
  privateSearchTurns,
  stickers,
  telegramBotState,
  telegramUpdates,
  usageEvents,
} from './platform/schema.js'
import { createTelegramClient, type TelegramButtons } from './platform/telegram/client.js'
import { cleanupPath, webhookPath, webhookSecret } from './platform/telegram/webhook.js'
import { createOpenAIKeyRepository } from './repositories/openai-key-store.js'
import { createTelegramUpdates } from './repositories/telegram-updates.js'
import { createOpenAIAccounts } from './services/openai-dispatch.js'
import { dockerFixture } from './testing/docker-fixture.js'
import { simulatedTelegram } from './testing/simulated-telegram.js'
import { testDatabase } from './testing/test-db.js'
import { createHostedBot } from './vercel-telegram.js'
import handler from './vercel.js'

const origin = 'https://bot.example.test'
const token = '1234:synthetic'
const env = {
  VERCEL_ENV: 'production',
  TELEGRAM_BOT_TOKEN: token,
  TELEGRAM_OWNER_IDS: '123',
  TELEGRAM_CLIENT_ID: '1234',
  DASHBOARD_ORIGIN: origin,
  OPENAI_API_KEY: 'synthetic',
  CRON_SECRET: 'synthetic-scheduler-secret',
}
const secret = webhookSecret(token)
const withoutAI = { ...env, OPENAI_API_KEY: undefined, OPENAI_KEY_ENCRYPTION_KEY: 'invalid' }
const managed = { ...withoutAI, OPENAI_KEY_ENCRYPTION_KEY: randomBytes(32).toString('base64') }
const sender = { id: 123, first_name: 'Example' }
const chat = { id: sender.id, type: 'private' }
const privateMessage = (id: number, text: string) => ({
  update_id: id,
  message: { from: sender, chat, text },
})
const stickerMessage = (id: number, setName: string) => ({
  update_id: id,
  message: { from: sender, chat, sticker: { set_name: setName } },
})
const request = (body: object, proof = secret) =>
  new Request(origin + webhookPath, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': proof },
    body: JSON.stringify(body),
  })
let db: Pool
let dispose: () => Promise<void>

beforeAll(async () => {
  if (process.env.DOCKER_TEST === '1') {
    const fixture = await dockerFixture('webhook_')
    db = fixture.db
    dispose = fixture.dispose
  } else {
    db = await testDatabase()
    dispose = () => db.end()
  }
}, 20_000)
afterAll(async () => dispose?.())
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

it('rejects previews and unsigned requests before looking up senders', async () => {
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  vi.stubEnv('VERCEL_ENV', 'preview')
  const message = privateMessage(1, '/start')
  expect((await handler.fetch(request(message))).status).toBe(404)
  expect((await handler.fetch(new Request(origin + cleanupPath))).status).toBe(404)
  expect(() => createHostedBot(db, { ...env, VERCEL_ENV: 'preview' })).toThrow()
  expect(() => createHostedBot(db, { ...env, TELEGRAM_CLIENT_ID: '123' })).toThrow()
  expect(() => createHostedBot(db, { ...managed, DATABASE_URL_UNPOOLED: 'direct' })).toThrow()
  const receive = createHostedBot(db, env)
  expect((await receive(request(message, 'wrong'))).status).toBe(401)
  expect((await receive(request(message, ''))).status).toBe(401)
  expect((await receive(new Request(origin + webhookPath))).status).toBe(405)
  expect((await receive(request({}))).status).toBe(400)
  const group = { ...message.message, chat: { id: -99, type: 'group' } }
  expect((await receive(request({ update_id: 2, message: group }))).status).toBe(204)
  expect(fetcher).not.toHaveBeenCalled()
})

it('checks webhook delivery independently of optional AI credentials', async () => {
  const check = vi.spyOn(database, 'checkDatabase').mockResolvedValue(undefined)
  const query = vi.spyOn(db, 'query')
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  for (const config of [env, withoutAI, managed, { ...env, OPENAI_API_KEY: '' }]) {
    expect((await createHostedBot(db, config)(request({ update_id: 0 }))).status).toBe(204)
  }
  expect(check).toHaveBeenCalledTimes(4)
  expect(query).not.toHaveBeenCalled()
  expect(fetcher).not.toHaveBeenCalled()
})

it.runIf(process.env.DOCKER_TEST === '1')(
  'checks hosted readiness before switching Telegram',
  async () => {
    const probe = () => request({ update_id: 0 })
    const receive = createHostedBot(db, env)
    expect((await receive(probe())).status).toBe(204)
    expect((await createHostedBot(db, withoutAI)(probe())).status).toBe(204)
    expect((await createHostedBot(db, { ...env, CRON_SECRET: '' })(probe())).status).toBe(503)
    // Keep the relation in this test schema so the search path cannot fall back to public.
    await db.query('ALTER TABLE telegram_bot_state RENAME COLUMN expires_at TO unavailable')
    try {
      await expect(receive(probe())).rejects.toThrow()
    } finally {
      await db.query('ALTER TABLE telegram_bot_state RENAME COLUMN unavailable TO expires_at')
    }
  },
)

it('allows Telegram to retry a failed lookup without forgetting the pending update', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(Response.json({ ok: true, result: { username: 'TestBot' } }))
    .mockResolvedValueOnce(Response.json({ ok: true, result: { message_id: 1 } }))
  vi.stubGlobal('fetch', fetcher)
  const receive = createHostedBot(db, env)
  const start = privateMessage(3, '/start')
  expect((await receive(request(start))).status).toBe(503)
  expect((await receive(request(privateMessage(4, '/collections')))).status).toBe(503)
  expect((await receive(request(start))).status).toBe(204)
  expect(fetcher).toHaveBeenCalledTimes(3)
  await receive(request(privateMessage(4, '/unknown')))
})

it('can switch delivery in either direction without dropping pending messages', async () => {
  const fetcher = vi.fn<typeof fetch>(async () => Response.json({ ok: true, result: true }))
  const client = createTelegramClient(token, fetcher)
  await client.setWebhook(origin + webhookPath, secret)
  await client.deleteWebhook()
  expect(secret).not.toContain(token)
  expect(secret).toMatch(/^[a-zA-Z0-9_-]+$/)
  const bodies = fetcher.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))
  expect(bodies).toEqual([
    {
      url: origin + webhookPath,
      secret_token: secret,
      allowed_updates: ['message', 'callback_query', 'inline_query'],
      max_connections: 8,
      drop_pending_updates: false,
    },
    { drop_pending_updates: false },
  ])
})

it('handles subscriptions, batch imports and search retries across cold starts', async () => {
  const store = orm(db)
  const [collection] = await store.insert(collections).values({ name: 'Sample' }).returning()
  const pack = 'e2e_garden_by_stickoji_bot'
  const bot = simulatedTelegram()
  const messages: string[] = []
  let throttleNextReceipt = false
  let buttons: TelegramButtons[number] = []
  const sent: string[] = []
  const answers: unknown[] = []
  const unexpected: string[] = []
  const ok = (result: unknown) => Response.json({ ok: true, result })
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(String(input))
    const method = url.pathname.split('/').at(-1)!
    const body = JSON.parse(String(init?.body ?? '{}'))
    if (url.hostname === 'api.telegram.org') {
      if (method === 'getMe') return ok({ username: 'TestBot' })
      if (method === 'getStickerSet') return ok(await bot.getStickerSet(body.name))
      if (method === 'getFile') return ok({ file_path: 'files/' + body.file_id.replace(':', '.') })
      if (url.pathname.startsWith('/file/'))
        return new Response(new Uint8Array(await bot.downloadSticker(method.replace('.', ':'))))
      if (method === 'answerInlineQuery') {
        answers.push(body)
        return ok(true)
      }
      if (method === 'sendChatAction' || method === 'answerCallbackQuery') return ok(true)
      if (method === 'editMessageText') {
        messages[body.message_id - 1] = body.text
        buttons = body.reply_markup?.inline_keyboard?.flat() ?? []
        return ok({ message_id: body.message_id })
      }
      if (method === 'sendMessage') {
        if (throttleNextReceipt && body.text.startsWith('Added')) {
          throttleNextReceipt = false
          return Response.json(
            { ok: false, error_code: 429, parameters: { retry_after: 1 } },
            { status: 429 },
          )
        }
        messages.push(body.text)
        buttons = body.reply_markup?.inline_keyboard?.flat() ?? []
        return ok({ message_id: messages.length })
      }
      if (method === 'sendSticker') {
        sent.push(body.sticker)
        return ok({ message_id: 10 + sent.length })
      }
    }
    unexpected.push(method)
    throw new Error('Unexpected network request.')
  }
  vi.stubGlobal('fetch', fetcher)
  const decide = vi.spyOn(provider, 'decide').mockImplementation(() =>
    openAIRequest(async () => ({
      value: {
        calls: [],
        ids: [],
        clarification: 'Which color?',
        constraints: { subject: 'garden', motion: 'any' },
      },
      inputTokens: 30,
      outputTokens: 5,
    })),
  )
  const enqueue = vi.fn(async (jobId: string) => {
    const [persisted] = await store.select().from(jobs).where(eq(jobs.id, jobId))
    expect(persisted).toMatchObject({ hosted: true, state: 'queued' })
  })
  async function deliver(update: object, config: NodeJS.ProcessEnv = withoutAI) {
    const response = await createHostedBot(db, config, enqueue)(request(update))
    expect(response.status).toBe(204)
  }
  function click(id: number, label: string) {
    const button = buttons.find(({ text }) => text === label)
    if (!button || !('callback_data' in button)) throw new Error('Missing button: ' + label)
    return {
      update_id: id,
      callback_query: {
        id: String(id),
        from: sender,
        message: { chat, message_id: messages.length },
        data: button.callback_data,
      },
    }
  }
  const sub = privateMessage(10, '/start sub_' + collection.id)
  await deliver(sub)
  await deliver(sub)
  expect(messages).toHaveLength(1)
  expect(await store.select().from(collectionSubscriptions)).toHaveLength(1)
  await deliver(privateMessage(11, '/import'))
  const upload = stickerMessage(12, pack)
  await deliver(upload)
  await deliver(upload)
  expect(messages.at(-1)).toContain('Stickers: 5')
  expect(messages.filter((text) => text.startsWith('Added'))).toHaveLength(1)
  expect(await store.select().from(stickers)).toHaveLength(5)
  expect(await store.select().from(auditLog).where(eq(auditLog.source, 'telegram'))).toContainEqual(
    expect.objectContaining({ actorId: 123n, source: 'telegram' }),
  )
  expect(await store.select().from(jobs)).toEqual([])
  const analyze = click(49, 'Analyze set…')
  expect(enqueue).not.toHaveBeenCalled()
  await store.update(stickers).set({ manual_tags: ['sunny'] })
  await deliver(privateMessage(13, 'sunny'))
  expect(sent).toHaveLength(3)
  await deliver({
    update_id: 14,
    inline_query: { id: 'query', query: 'Sample sunny', offset: '', from: sender },
  })
  expect(answers).toMatchObject([
    { inline_query_id: 'query', is_personal: true, results: expect.any(Array) },
  ])
  expect(answers[0]).toHaveProperty('results.length', 5)
  expect(decide).not.toHaveBeenCalled()
  expect(await store.select().from(usageEvents)).toEqual([])
  const ask = privateMessage(15, '/ask sunny')
  await deliver(ask, env)
  await deliver(ask, env)
  expect(decide).toHaveBeenCalledTimes(1)
  expect(await store.select().from(usageEvents)).toMatchObject([{ key_id: 'environment' }])
  expect(messages.at(-1)).toContain('Which color?')
  await deliver(
    {
      update_id: 16,
      message: {
        chat,
        from: sender,
        text: 'blue',
        reply_to_message: { message_id: messages.length },
      },
    },
    env,
  )
  expect(decide).toHaveBeenCalledTimes(2)
  expect(decide.mock.calls[1][0].constraints?.subject).toEqual('garden')

  // The owner subscribes only to Sample. A new import must still offer all current collections.
  const [summer] = await store
    .insert(collections)
    .values([{ name: 'Summer' }, { name: 'Spring' }])
    .returning()
  await deliver(privateMessage(40, '/import'))
  expect(buttons.map(({ text }) => text)).toEqual(
    expect.arrayContaining(['Sample', 'Summer', 'Spring']),
  )
  const select = click(41, 'Summer')
  expect(select.callback_query.data).toBe('import:' + summer.id)
  await deliver(select)
  expect(buttons.map(({ text }) => text)).toContain('Change collection')

  // A delayed sticker can arrive after a newer one in the same batch.
  const later = stickerMessage(43, 'e2e_cleared_by_stickoji_bot')
  throttleNextReceipt = true
  await deliver(later)
  expect(throttleNextReceipt).toBe(false)
  expect(messages.at(-1)).toMatch(/^Added .*Summer.*Stickers: 2/)
  const done = click(44, 'Done')
  await deliver(stickerMessage(42, pack))
  expect(messages.at(-1)).toMatch(/^Added .*Summer.*Stickers: 5/)
  const linked = await store
    .select()
    .from(collectionSets)
    .where(eq(collectionSets.collection_id, summer.id))
  expect(linked).toHaveLength(2)
  const replies = messages.length
  await deliver(later)
  expect(messages).toHaveLength(replies)
  await deliver(done)
  await deliver(stickerMessage(45, pack))
  expect(messages.filter((text) => text.startsWith('Added'))).toHaveLength(3)
  const imports = await store.select().from(auditLog).where(eq(auditLog.action, 'set.import'))
  expect(imports).toHaveLength(3)
  expect(await store.select().from(jobs)).toEqual([])

  const { keys } = createOpenAIAccounts(createOpenAIKeyRepository(db), managed)
  const added = await keys.add({ apiKey: 'sk-test-managed', priority: 10, enabled: true })
  if (!added.ok) throw new Error('Expected an encrypted key.')
  const { id } = added.value
  await deliver(privateMessage(46, '/ask sunny'), managed)
  expect(messages.at(-1)).toContain('Which color?')
  expect(await store.select().from(usageEvents).where(eq(usageEvents.key_id, id))).toMatchObject([
    { operation: 'agent', outcome: 'success' },
  ])

  // The environment-only deployment must not reuse its key after activation or deletion.
  await store.update(stickers).set({ manual_tags: ['sunny'] })
  for (const updateId of [47, 48]) {
    if (updateId === 48) await keys.remove({ id })
    sent.length = 0
    await deliver(privateMessage(updateId, '/ask sunny'), env)
    expect(messages.at(-1)).toContain('Using keywords')
    expect(sent).toHaveLength(3)
    expect(sent.every((file) => file.startsWith(pack + ':'))).toBe(true)
  }
  expect(
    await store.select().from(usageEvents).where(eq(usageEvents.outcome, 'failed')),
  ).toMatchObject([
    { cost: 0, reserved: 0, key_id: null },
    { cost: 0, reserved: 0, key_id: null },
  ])
  // A successful import only opens a preview. Each click runs on a fresh instance.
  await deliver(analyze)
  expect(messages.at(-1)).toContain('5 eligible')
  expect(enqueue).not.toHaveBeenCalled()
  const approval = click(50, 'Confirm analysis')
  await deliver(approval)
  expect(messages.at(-1)).toContain('Queued 5')
  await deliver(approval)
  await deliver({ ...approval, update_id: 51 })
  expect(messages.at(-1)).toContain('no longer active')
  expect(enqueue).toHaveBeenCalledTimes(5)
  expect(new Set(enqueue.mock.calls.flat()).size).toBe(5)
  expect(enqueue.mock.settledResults.every((result) => result.type === 'fulfilled')).toBe(true)
  await deliver(privateMessage(52, '/manage'))
  expect(messages.at(-1)).toContain('Manage library')
  expect(unexpected).toEqual([])
}, 15_000)

it('serializes private requests per sender, expires abandoned claims and ignores superseded queries', async () => {
  const first = createTelegramUpdates(db)
  const second = createTelegramUpdates(db)
  expect(await first.claim(21, 'one', false)).toBe('claimed')
  expect(await second.claim(21, 'one', false)).toBe('duplicate')
  expect(await second.claim(22, 'one', false)).toBe('busy')
  expect(await second.claim(23, 'two', false)).toBe('claimed')
  await first.release(21)
  expect(await second.claim(24, 'one', false)).toBe('busy')
  expect(await second.claim(22, 'one', false)).toBe('claimed')
  await orm(db)
    .update(telegramUpdates)
    .set({ receivedAt: new Date(Date.now() - 6 * 60_000) })
    .where(eq(telegramUpdates.id, 22))
  expect(await first.claim(24, 'one', false)).toBe('claimed')
  expect(await first.claim(25, 'one', true)).toBe('claimed')
  expect(await second.claim(26, 'one', true)).toBe('claimed')
  expect(await first.isCurrent(25, 'one')).toBe(false)
  expect(await second.isCurrent(26, 'one')).toBe(true)
})

it('requires a separate scheduler secret and cleans expired entries only', async () => {
  const store = orm(db)
  const old = new Date(Date.now() - 25 * 3600_000)
  await store.insert(telegramUpdates).values([{ id: 31, receivedAt: old }, { id: 32 }])
  await store.insert(privateSearchTurns).values([
    { update_id: 31n, telegram_user_id: 123n, created_at: old },
    { update_id: 32n, telegram_user_id: 123n },
  ])
  await store
    .insert(telegramBotState)
    .values({ key: 'expired', owner: 'one', value: 'opaque', expiresAt: old })
  const receive = createHostedBot(db, withoutAI)
  function clean(value: string) {
    return receive(
      new Request(origin + cleanupPath, { headers: { authorization: 'Bearer ' + value } }),
    )
  }
  expect((await clean(secret)).status).toBe(401)
  expect((await clean(env.CRON_SECRET)).status).toBe(204)
  expect(
    await store.select().from(telegramBotState).where(eq(telegramBotState.key, 'expired')),
  ).toEqual([])
  expect((await store.select().from(telegramUpdates)).map((r) => r.id)).not.toContain(31)
  expect((await store.select().from(telegramUpdates)).map((r) => r.id)).toContain(32)
  expect((await store.select().from(privateSearchTurns)).map((r) => r.update_id)).not.toContain(31n)
  expect((await store.select().from(privateSearchTurns)).map((r) => r.update_id)).toContain(32n)
})
