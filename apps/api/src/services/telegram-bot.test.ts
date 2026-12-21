import { expect, it, vi } from 'vitest'
import { createTelegramClient, TelegramApiError } from '../platform/telegram/client.js'
import { runTelegramBot } from './telegram-bot.js'
import { createTelegramCollections } from './telegram-collections.js'

const token = '123:LOCAL_TEST'

it('answers a private Start command and advances past the whole update batch', async () => {
  const stop = new AbortController()
  const subscribe = vi.fn()
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({
        ok: true,
        result: [
          { update_id: 10, message: { chat: { id: -1, type: 'group' }, text: '/start' } },
          { update_id: 11, message: { chat: { id: 1, type: 'private' }, text: '/starter' } },
          { update_id: 12, message: { chat: { id: 1, type: 'private' }, text: '/start' } },
          { update_id: 13, message: { chat: { id: 1, type: 'private' } } },
        ],
      }),
    )
    .mockResolvedValueOnce(Response.json({ ok: true, result: { message_id: 123 } }))
    .mockImplementationOnce(async () => {
      stop.abort()
      return Response.json({ ok: true, result: [] })
    })
  const client = createTelegramClient(token, fetcher)
  const repository = { subscribe, listCollections: vi.fn(), unsubscribe: vi.fn() }
  const handleCollections = createTelegramCollections(
    client,
    repository,
    'StickojiTestBot',
    stop.signal,
  )
  await runTelegramBot(client, stop.signal, { handleCollections })

  const endpoint = `https://api.telegram.org/bot${token}`
  expect(fetcher).toHaveBeenCalledTimes(3)
  expect(subscribe).not.toHaveBeenCalled()
  expect(fetcher).toHaveBeenNthCalledWith(
    2,
    `${endpoint}/sendMessage`,
    expect.objectContaining({ body: '{"chat_id":1,"text":"Welcome to Stickoji!"}' }),
  )
  expect(fetcher).toHaveBeenNthCalledWith(
    3,
    `${endpoint}/getUpdates`,
    expect.objectContaining({
      body: '{"offset":14,"timeout":10,"allowed_updates":["message","callback_query","inline_query"]}',
    }),
  )
})

it('stops polling on a Telegram conflict', async () => {
  const conflict = new TelegramApiError('getUpdates', 409)
  const client = {
    getUpdates: vi.fn().mockRejectedValue(conflict),
    sendMessage: vi.fn(),
  }
  await expect(runTelegramBot(client, new AbortController().signal)).rejects.toBe(conflict)
  expect(client.getUpdates).toHaveBeenCalledOnce()
  expect(client.sendMessage).not.toHaveBeenCalled()
})

it('uses the Telegram sender to subscribe from a private share link', async () => {
  const collection = 'dbc83ffd-e562-4fc0-a7c9-c9e42888502e'
  const telegramUser = 4503599627370495
  const stop = new AbortController()
  const linkedMessage = {
    chat: { id: 321, type: 'private' },
    from: { id: telegramUser },
    text: `/start sub_${collection}`,
  }
  const client = {
    getUpdates: vi
      .fn()
      .mockResolvedValueOnce([
        { update_id: 1, message: linkedMessage },
        { update_id: 2, message: linkedMessage },
        { update_id: 3, message: { ...linkedMessage, text: '/start sub_bad-link' } },
        { update_id: 4, message: { ...linkedMessage, chat: { id: -1, type: 'group' } } },
      ])
      .mockImplementationOnce(async () => {
        stop.abort()
        return []
      }),
    sendMessage: vi.fn(),
    requestReply: vi.fn(),
    editMessageText: vi.fn(),
    answerCallbackQuery: vi.fn(),
  }
  const subscribe = vi
    .fn()
    .mockResolvedValueOnce({ name: 'Test Collection', created: true })
    .mockResolvedValueOnce({ name: 'Test Collection', created: false })

  const repository = { subscribe, listCollections: vi.fn(), unsubscribe: vi.fn() }
  const handleCollections = createTelegramCollections(
    client,
    repository,
    'StickojiTestBot',
    stop.signal,
  )
  await runTelegramBot(client, stop.signal, { handleCollections })
  expect(subscribe.mock.calls).toEqual([
    [String(telegramUser), collection],
    [String(telegramUser), collection],
  ])
  expect(client.sendMessage.mock.calls.map(([chatId, text]) => [chatId, text])).toEqual([
    [321, expect.stringMatching(/^Subscribed to Test Collection\.\n\nIf Stickoji/)],
    [321, 'You are already subscribed to Test Collection.'],
    [321, 'This collection link is unavailable.'],
  ])
})
