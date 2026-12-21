import { expect, it, vi } from 'vitest'
import { TelegramApiError } from '../platform/telegram/client.js'
import { collectionChoices, createTelegramCollections } from './telegram-collections.js'

const nekopen = 'c5ee555b-96af-4700-a15e-74a7d24f8f81'
const suica = 'a4cacaf4-6bf2-4a0c-8b75-9c13a8c6ed07'
const privateChat = { id: 20, type: 'private' }
const user = { id: 1 }
const signal = new AbortController().signal
const command = (text: string) => ({
  update_id: 1,
  message: { chat: privateChat, from: user, text },
})
const callback = (data: string) => ({
  id: 'callback',
  from: user,
  data,
  message: { chat: privateChat, message_id: 11 },
})
const subscribeNekopen = {
  text: 'Subscribe to Nekopen',
  callback_data: `collections:subscribe:${nekopen}`,
}
const searchNekopen = { text: 'Search Nekopen', switch_inline_query: 'Nekopen ' }
const inlineTip =
  'If Stickoji doesn’t appear when you type @, try closing Telegram completely and reopening it.'
const askAndSearch = [
  { text: 'Ask AI', callback_data: 'search:enable' },
  { text: 'Search in chat', switch_inline_query: '' },
]

function setup() {
  const subscribed = new Set<number>()
  const client = {
    sendMessage: vi.fn(),
    editMessageText: vi.fn(),
    requestReply: vi.fn(),
    answerCallbackQuery: vi.fn(),
  }
  const repository = {
    listCollections: vi.fn(async (userId: number) => [
      { id: nekopen, name: 'Nekopen', subscribed: subscribed.has(userId) },
      { id: suica, name: 'Suica', subscribed: false },
    ]),
    subscribe: vi.fn(async (userId: string) => {
      const created = !subscribed.has(Number(userId))
      subscribed.add(Number(userId))
      return { name: 'Nekopen', created }
    }),
    unsubscribe: vi.fn(async (userId: string) => ({
      name: 'Nekopen',
      removed: subscribed.delete(Number(userId)),
    })),
  }
  const clear = vi.fn()
  const resume = vi.fn()
  const redeem = vi.fn().mockResolvedValue('granted')
  const handle = createTelegramCollections(
    client,
    repository,
    'SampleBot',
    signal,
    {
      clear,
      resume,
      inlineKeyword: vi.fn(),
    },
    redeem,
  )
  async function click(data: string) {
    return handle({ update_id: 2, callback_query: callback(data) })
  }
  return { subscribed, client, repository, handle, click, clear, resume, redeem }
}

it('redeems an invitation only for its private sender and keeps collection links separate', async () => {
  const { handle, redeem, client, repository } = setup()
  const token = 'A'.repeat(43)
  const text = '/start@SampleBot invite_' + token
  const message = { chat: privateChat, from: { id: privateChat.id }, text }
  await handle(command(text))
  await handle({ update_id: 2, message: { ...message, chat: { ...privateChat, type: 'group' } } })
  await handle({ update_id: 3, message: { ...message, from: { ...message.from, is_bot: true } } })
  await handle({
    update_id: 4,
    message: { ...message, text: text.replace('SampleBot', 'OtherBot') },
  })
  expect(redeem).not.toHaveBeenCalled()
  expect(client.sendMessage).not.toHaveBeenCalled()
  expect(await handle({ update_id: 5, message })).toBe(true)
  expect(redeem).toHaveBeenCalledExactlyOnceWith('20', token)
  expect(client.sendMessage).toHaveBeenCalledWith(20, expect.stringContaining('/import'), signal)
  expect(repository.subscribe).not.toHaveBeenCalled()
  expect(repository.listCollections).not.toHaveBeenCalled()

  redeem.mockRejectedValueOnce(new Error('Unavailable'))
  expect(await handle({ update_id: 6, message })).toBe(true)
  expect(client.sendMessage).toHaveBeenLastCalledWith(20, expect.stringContaining('retry'), signal)
  expect(JSON.stringify(client.sendMessage.mock.calls)).not.toContain(token)
  await handle(command('/start sub_' + nekopen))
  expect(repository.subscribe).toHaveBeenCalledOnce()
  expect(redeem).toHaveBeenCalledTimes(2)
})

it('offers subscriptions on Start and adds search shortcuts in place after a tap', async () => {
  const { client, repository, handle, click, resume } = setup()
  await handle(command('/start'))
  expect(client.sendMessage).toHaveBeenCalledWith(
    20,
    expect.stringContaining('send a keyword'),
    signal,
    [
      [subscribeNekopen],
      [{ text: 'Subscribe to Suica', callback_data: `collections:subscribe:${suica}` }],
    ],
  )
  await click(subscribeNekopen.callback_data)
  expect(repository.subscribe).toHaveBeenCalledExactlyOnceWith('1', nekopen)
  expect(client.answerCallbackQuery).toHaveBeenCalledExactlyOnceWith('callback', signal)
  expect(client.editMessageText).toHaveBeenCalledExactlyOnceWith(
    20,
    11,
    expect.stringContaining('Subscribed to Nekopen.'),
    signal,
    expect.arrayContaining([
      askAndSearch,
      [searchNekopen],
      [
        { text: 'Find by Name', callback_data: 'collections:find' },
        { text: 'My Subscriptions', callback_data: 'collections:subscriptions' },
      ],
      [{ text: 'Subscribe to Suica', callback_data: `collections:subscribe:${suica}` }],
    ]),
  )
  expect(resume).toHaveBeenCalledExactlyOnceWith(1, 11, nekopen, 20)
  expect(client.editMessageText.mock.lastCall?.[2]).toContain(inlineTip)
  expect(JSON.stringify(client.editMessageText.mock.lastCall)).not.toContain('Unsubscribe')
  expect(client.sendMessage).toHaveBeenCalledOnce()
  await handle(command('/collections'))
  expect(client.sendMessage.mock.lastCall?.[1]).toContain('@SampleBot sleepy')
  expect(client.sendMessage.mock.lastCall?.[3]?.[0]).toEqual(askAndSearch)
  expect(await click('search:enable')).toBe(false)
  expect(await handle(command('/start retry_abc'))).toBe(false)
})

it('shows the inline tip on Start once search is available and skips it when browsing', async () => {
  const { client, handle, subscribed } = setup()
  await handle(command('/start'))
  expect(client.sendMessage.mock.lastCall?.[1]).not.toContain(inlineTip)
  subscribed.add(user.id)
  await handle(command('/start'))
  expect(client.sendMessage.mock.lastCall?.[1]).toBe(
    `Send a keyword here or type @SampleBot sleepy in any chat.\n\n${inlineTip}`,
  )
  await handle(command('/collections'))
  expect(client.sendMessage.mock.lastCall?.[1]).not.toContain(inlineTip)
  expect(client.sendMessage).toHaveBeenCalledTimes(3)
})

it.each(['/start inline_help', '/start search_stickers'])(
  'includes the tip when opening search instructions with %s',
  async (commandText) => {
    const { client, handle, subscribed } = setup()
    subscribed.add(user.id)
    await handle(command(commandText))
    expect(client.sendMessage.mock.lastCall?.[1]).toContain(inlineTip)
    expect(client.sendMessage.mock.lastCall?.[3]?.[0]).toEqual(askAndSearch)
  },
)

it('finds collections by name and updates only the callback sender’s subscriptions', async () => {
  const { subscribed, client, repository, handle, click, clear } = setup()
  await click('collections:find')
  expect(client.requestReply).toHaveBeenCalledWith(
    20,
    'Reply with a collection name or part of it.',
    'Collection name',
    signal,
  )

  await handle({
    update_id: 2,
    message: {
      chat: privateChat,
      from: user,
      text: 'ＮＥＫＯ',
      reply_to_message: {
        from: { username: 'SampleBot' },
        text: 'Reply with a collection name or part of it.',
      },
    },
  })
  expect(client.sendMessage.mock.lastCall?.[3]?.[0]).toEqual([subscribeNekopen])
  expect(JSON.stringify(client.sendMessage.mock.lastCall)).not.toContain('Suica')
  await click(subscribeNekopen.callback_data)
  await handle(command('/subscriptions'))
  expect(client.sendMessage.mock.lastCall?.[3]).toContainEqual([
    searchNekopen,
    { text: 'Unsubscribe', callback_data: `collections:unsubscribe:${nekopen}` },
  ])
  expect(JSON.stringify(client.sendMessage.mock.lastCall)).not.toContain('Suica')

  const remove = callback(`collections:unsubscribe:${nekopen}`)
  await handle({
    update_id: 5,
    callback_query: { ...remove, message: { ...remove.message, chat: { id: -1, type: 'group' } } },
  })
  expect(repository.unsubscribe).not.toHaveBeenCalled()
  await handle({ update_id: 6, callback_query: { ...remove, from: { id: 2 } } })
  expect(subscribed.has(1)).toBe(true)
  expect(clear).not.toHaveBeenCalled()
  await handle({ update_id: 7, callback_query: remove })
  expect(subscribed.size).toBe(0)
  expect(clear).toHaveBeenCalledExactlyOnceWith(1)
  expect(client.editMessageText.mock.lastCall?.[2]).toContain('Unsubscribed from Nekopen.')
  expect(client.editMessageText.mock.lastCall?.[4]?.[0]).toEqual([subscribeNekopen])
})

it('keeps share links idempotent and never resumes an earlier search from a link', async () => {
  const { handle, client, resume } = setup()
  const link = command(`/start sub_${nekopen}`)
  await handle(link)
  await handle(link)
  expect(client.sendMessage.mock.calls.map((call) => call[1])).toEqual([
    `Subscribed to Nekopen.\n\n${inlineTip}`,
    'You are already subscribed to Nekopen.',
  ])
  expect(client.sendMessage.mock.lastCall?.[3]?.[0]).toEqual([searchNekopen])
  expect(resume).not.toHaveBeenCalled()
})

it('paginates large catalogs in one message and preserves the name filter', async () => {
  const { handle, repository, click, client } = setup()
  const entries = Array.from({ length: 100 }, (_, id) => ({
    id: String(id),
    name: 'Winter ' + id,
    subscribed: false,
  }))
  repository.listCollections.mockResolvedValue([
    { id: suica, name: 'Suica', subscribed: false },
    ...entries,
  ])
  await handle(command('/collections winter'))
  expect(client.sendMessage).toHaveBeenCalledOnce()
  const rows = client.sendMessage.mock.lastCall?.[3]
  expect(rows.length).toBeLessThan(10)
  expect(rows[0][0].text).toBe('Subscribe to Winter 0')
  await click(rows[6][0].callback_data)
  expect(client.editMessageText.mock.lastCall?.[4][0][0].text).toBe('Subscribe to Winter 6')
  expect(client.editMessageText.mock.lastCall?.[2]).toContain('Page 2 of 17')
  expect(client.sendMessage).toHaveBeenCalledOnce()
  expect(collectionChoices(entries)).toHaveLength(5)
  expect(collectionChoices(entries).at(-1)).toEqual([
    { text: 'Browse Collections', callback_data: 'collections:browse' },
  ])
})

it('sends one fresh menu when the old menu can no longer be edited', async () => {
  const { click, client, repository } = setup()
  client.editMessageText.mockRejectedValueOnce(new TelegramApiError('editMessageText', 400))
  await click(subscribeNekopen.callback_data)
  expect(repository.subscribe).toHaveBeenCalledOnce()
  expect(client.sendMessage).toHaveBeenCalledOnce()
  expect(client.sendMessage.mock.lastCall?.[3]?.[0]).toEqual(askAndSearch)
})
