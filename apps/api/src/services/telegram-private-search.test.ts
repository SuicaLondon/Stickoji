import { afterEach, expect, it, vi } from 'vitest'
import type { Provider, SearchConstraints } from '../contracts/inference.js'
import type { SearchCharacter } from '../search/characters.js'
import { createSearchService } from './discovery.js'
import { createTelegramInlineSearch } from './telegram-inline-search.js'
import { createTelegramCollections } from './telegram-collections.js'
import { createTelegramPrivateSearch } from './telegram-private-search.js'

const fresh = { subject: '', motion: 'any' }
const penguin: SearchConstraints = { subject: 'tired penguin', motion: 'animated' }
const collection = { id: 'friends', name: 'Friends', subscribed: true }

function fixture() {
  let messageId = 0
  const sent = async () => ({ message_id: ++messageId })
  const client = {
    sendMessage: vi.fn().mockImplementation(sent),
    sendSticker: vi.fn().mockImplementation(sent),
    requestReply: vi.fn().mockImplementation(sent),
    choosingSticker: vi.fn().mockResolvedValue(true),
    answerCallbackQuery: vi.fn(),
  }
  const repository = {
    scope: vi.fn(async () => ({ ids: ['sticker'], total: 1 })),
    characters: vi.fn(async (): Promise<SearchCharacter[]> => []),
    visibleCharacters: vi.fn(async () => []),
    hints: vi.fn(async () => []),
    hasEmbeddings: vi.fn(async () => false),
    lookupDocuments: vi.fn(async () => [
      { id: 'sticker', text: '', description: 'tired penguin', score: 1 },
    ]),
  }
  const decide = vi.fn<Provider['decide']>(async ({ history }) => {
    if (!history.length)
      return {
        value: {
          calls: [{ mode: 'description', query: 'penguin' }],
          ids: [],
          constraints: penguin,
          clarification: null,
        },
      }
    const [result] = history[0].results
    return { value: { calls: [], ids: [result.id, 'unseen', result.id], clarification: null } }
  })
  const agent = createSearchService(
    repository,
    {
      settings: async () => ({ toolLimit: 5 }),
      metered: async (_, call) => (await call()).value,
    },
    { decide, embed: vi.fn(), analyze: vi.fn() },
  )
  const options = {
    username: 'ExampleBot',
    listCollections: vi.fn(async () => [collection]),
    characterCollections: vi.fn(async (): Promise<string[]> => []),
    browse: vi.fn(),
    search: vi.fn(async () => [{ id: 'tagged', fileId: 'tagged' }]),
    deliveryFile: vi.fn(
      async (_user: number, _collections: string[], id: string): Promise<string | undefined> => id,
    ),
    claimTurn: vi.fn(async () => 'claimed' as 'claimed' | 'limit' | 'duplicate'),
    agentFor: vi.fn(() => agent.privateTurn),
  }
  const bot = createTelegramPrivateSearch(client, options, new AbortController().signal)
  let update = 0
  const chat = { type: 'private', id: 1 }
  const send = (text: string, id = 1, replyTo?: number) =>
    bot.receive({
      update_id: ++update,
      message: {
        chat: { ...chat, id },
        from: { id },
        text,
        reply_to_message: { message_id: replyTo, from: { username: 'ExampleBot' } },
      },
    })
  const tap = (data: string, messageId = 1, user = 1) =>
    bot.receive({
      update_id: ++update,
      callback_query: {
        id: 'tap',
        data,
        from: { id: user },
        message: { chat: { ...chat, id: user }, message_id: messageId },
      },
    })
  return { bot, options, repository, client, decide, send, tap }
}

afterEach(() => vi.useRealTimers())

const chick = { id: 'chick', name: 'Chibisuke', species: 'penguin', aliases: ['企鵝弟弟'] }

it('offers a related collection for an unavailable character without expanding or charging', async () => {
  const { options, repository, client, decide, send } = fixture()
  options.listCollections.mockResolvedValue([
    collection,
    { id: 'birds', name: 'Birds', subscribed: false },
    { id: 'other', name: 'Other', subscribed: false },
  ])
  repository.characters.mockResolvedValue([chick])
  repository.scope.mockResolvedValue({ ids: [], total: 0 })
  options.characterCollections.mockResolvedValue(['birds', 'friends', 'unknown'])
  await send('/ask 有沒有企鵝弟弟拿著愛心的貼圖')
  expect(repository.scope).toHaveBeenCalledExactlyOnceWith(['friends'], ['chick'], [])
  expect(options.characterCollections).toHaveBeenCalledExactlyOnceWith('chick')
  expect(client.sendMessage.mock.lastCall?.[3]).toEqual([
    [{ text: 'Subscribe to Birds', callback_data: 'collections:subscribe:birds' }],
  ])
  expect(client.sendSticker).not.toHaveBeenCalled()
  expect(options.search).not.toHaveBeenCalled()
  expect(options.claimTurn).not.toHaveBeenCalled()
  expect(decide).not.toHaveBeenCalled()
})

it('asks for clarification instead of suggesting subscriptions for a shared alias', async () => {
  const { options, repository, client, send } = fixture()
  repository.characters.mockResolvedValue([chick, { ...chick, name: 'Other', id: 'other' }])
  await send('/ask 企鵝弟弟')
  expect(client.requestReply.mock.lastCall?.[1]).toContain('share that name')
  expect(options.characterCollections).not.toHaveBeenCalled()
  expect(options.claimTurn).not.toHaveBeenCalled()
})

it('only handles private searches and checks subscriptions before prompting or charging', async () => {
  const { bot, options, send, client, decide } = fixture()
  await bot.receive({
    update_id: 10,
    message: { chat: { type: 'group', id: -3 }, from: { id: 1 }, text: '/ask penguin' },
  })
  await send('/import')
  await send('/ask@AnotherBot cat')
  await send('/asking cat')
  expect(options.listCollections).not.toHaveBeenCalled()
  options.listCollections.mockResolvedValueOnce([])
  await send('/ask cat')
  expect(client.sendMessage.mock.lastCall?.[3][0][0].callback_data).toBe('collections:browse')
  await send('cat')
  expect(client.sendSticker).toHaveBeenCalledExactlyOnceWith(1, 'tagged', expect.any(AbortSignal), [
    [expect.objectContaining({ callback_data: expect.stringMatching(/^search:ask:/) })],
  ])
  expect(decide).not.toHaveBeenCalled()
  expect(options.claimTurn).not.toHaveBeenCalled()
})

it('asks directly and applies previous clues only to replies to the corresponding sticker', async () => {
  const { options, client, repository, decide, send } = fixture()
  await send('/ask@EXAMPLEBOT   moving\npenguin')
  expect(client.requestReply).not.toHaveBeenCalled()
  expect(client.sendMessage).not.toHaveBeenCalled()
  expect(decide.mock.calls[0][0]).toMatchObject({ query: 'moving penguin', constraints: fresh })
  expect(client.sendSticker).toHaveBeenCalledExactlyOnceWith(
    1,
    'sticker',
    expect.any(AbortSignal),
    [[{ text: 'Refine with AI', callback_data: 'search:refine' }]],
  )
  await send('/ask owl', 1, 1)
  expect(decide.mock.calls[2][0].constraints).toEqual(fresh)
  await send('tired', 1, 1)
  expect(decide.mock.calls[4][0].constraints).toEqual(penguin)
  await send('penguin', 2, 1)
  expect(options.search).toHaveBeenCalledWith(2, ['friends'], 'penguin', 0, 3, undefined)
  await send('penguin')
  expect(options.search).toHaveBeenLastCalledWith(1, ['friends'], 'penguin', 0, 3, undefined)
  expect(options.claimTurn).toHaveBeenCalledTimes(3)
  expect(repository.lookupDocuments).toHaveBeenCalledWith(
    expect.objectContaining({ moving: true }),
    expect.anything(),
  )
})

it('opens a single reply prompt for a bare command, and rechecks delivery', async () => {
  const { options, client, decide, send } = fixture()
  await send('/ask')
  expect(client.requestReply.mock.lastCall?.[1]).toContain('OpenAI')
  expect(options.claimTurn).not.toHaveBeenCalled()
  options.deliveryFile.mockResolvedValueOnce(undefined)
  await send('moving penguin', 1, 1)
  expect(client.sendSticker).not.toHaveBeenCalled()
  expect(client.requestReply.mock.lastCall?.[1]).toContain('No matches')
  await send('tired', 1, 2)
  expect(decide.mock.calls[0][0].constraints).toEqual(fresh)
  expect(decide.mock.calls[2][0].constraints).toEqual(penguin)
  expect(options.deliveryFile).toHaveBeenCalledTimes(2)
  expect(client.sendSticker).toHaveBeenCalledExactlyOnceWith(
    1,
    'sticker',
    expect.any(AbortSignal),
    [[{ text: 'Refine with AI', callback_data: 'search:refine' }]],
  )
  expect(options.claimTurn).toHaveBeenCalledTimes(2)
})

it('preserves clues on outage, shows a clarification, and falls back at the daily limit', async () => {
  const { options, client, decide, send } = fixture()
  decide.mockResolvedValueOnce({
    value: { calls: [], ids: [], constraints: penguin, clarification: 'What color?' },
  })
  await send('/ask penguin')
  expect(client.requestReply.mock.lastCall?.[1]).toBe('What color?')
  decide.mockRejectedValueOnce(new Error('unavailable'))
  await send('blue', 1, 1)
  expect(client.sendMessage.mock.lastCall?.[1]).toContain('unavailable')
  await send('green', 1, 1)
  expect(decide.mock.calls[2][0].constraints).toEqual(penguin)
  options.claimTurn.mockResolvedValueOnce('limit')
  await send('/ask cat')
  expect(client.sendMessage.mock.lastCall?.[1]).toContain('Daily AI limit')
  expect(options.search).toHaveBeenLastCalledWith(1, ['friends'], 'cat', 0, 3, undefined)
  expect(decide).toHaveBeenCalledTimes(4)
})

it('expires reply clues and cancels in-flight delivery on unsubscribe', async () => {
  vi.useFakeTimers()
  const { client, decide, send, bot } = fixture()
  await send('/ask')
  await vi.advanceTimersByTimeAsync(600000)
  await send('cat', 1, 1)
  expect(decide).not.toHaveBeenCalled()
  decide.mockImplementationOnce(async () => {
    bot.clear(1)
    return { value: { calls: [], ids: [], clarification: 'Which cat?' } }
  })
  await send('/ask cat')
  expect(client.requestReply).toHaveBeenCalledTimes(1)
  expect(client.sendSticker).toHaveBeenCalledTimes(1)
})

it('starts Ask AI with one tap and lets users refine just that result without a command', async () => {
  const { client, decide, options, tap, send } = fixture()
  await tap('search:enable')
  expect(client.requestReply.mock.lastCall?.[1]).toContain('OpenAI')
  expect(options.claimTurn).not.toHaveBeenCalled()
  await send('a tired penguin', 1, 1)
  expect(client.choosingSticker).toHaveBeenCalledOnce()
  expect(decide.mock.calls[0][0].query).toBe('a tired penguin')
  await tap('search:refine', 2)
  expect(client.requestReply.mock.lastCall?.[1]).toContain('change')
  expect(options.claimTurn).toHaveBeenCalledOnce()
  await send('animated', 1, 3)
  expect(decide.mock.calls[2][0]).toMatchObject({ query: 'animated', constraints: penguin })
  await send('unrelated')
  expect(options.search).toHaveBeenCalledExactlyOnceWith(
    1,
    ['friends'],
    'unrelated',
    0,
    3,
    undefined,
  )
})

it('keeps collection prefixes on one-tap AI retries, with no implicit or duplicate charges', async () => {
  const { client, options, send, tap, decide, repository } = fixture()
  options.listCollections.mockResolvedValue([
    collection,
    { id: 'winter', name: 'Friends Winter', subscribed: true },
  ])
  options.search.mockResolvedValue([])
  await send('friends winter  暖桌')
  expect(options.search).toHaveBeenCalledExactlyOnceWith(
    1,
    ['winter'],
    '暖桌',
    0,
    3,
    'Friends Winter',
  )
  const data = client.sendMessage.mock.lastCall?.[3][0][0].callback_data
  expect(data).toMatch(/^search:ask:/)
  expect(data).not.toContain('暖桌')
  await tap(data, 1, 2)
  expect(options.claimTurn).not.toHaveBeenCalled()
  await tap(data)
  await tap(data)
  expect(options.claimTurn).toHaveBeenCalledOnce()
  expect(decide.mock.calls[0][0].query).toBe('暖桌')
  expect(repository.scope).toHaveBeenCalledWith(['winter'], [], [])
  await send('moving', 1, 3)
  expect(repository.scope).toHaveBeenLastCalledWith(['winter'], [], [])
  expect(client.sendMessage.mock.lastCall?.[1]).toContain('expired')
})

it('transfers only the original sender’s inline miss, then waits for an explicit AI tap', async () => {
  const { bot, send, options, client, tap, decide } = fixture()
  const key = await bot.continuePrivately(1, 'a penguin with a heart', 'friends')
  expect(key).toMatch(/^retry_[a-zA-Z0-9_-]{1,58}$/)
  const start = '/start ' + key
  await send(start, 2)
  expect(client.sendMessage.mock.lastCall?.[1]).toContain('expired')
  await send(start)
  expect(client.sendMessage.mock.lastCall?.[1]).toContain('a penguin with a heart')
  const button = client.sendMessage.mock.lastCall?.[3][0][0].callback_data
  expect(options.claimTurn).not.toHaveBeenCalled()
  expect(options.search).not.toHaveBeenCalled()
  await tap(button, 2)
  expect(decide.mock.calls[0][0].query).toBe('a penguin with a heart')
  await send(start)
  expect(client.sendMessage.mock.lastCall?.[1]).toContain('expired')
  expect(options.claimTurn).toHaveBeenCalledOnce()
})

it('does not forward an expired or revoked query to AI or another collection', async () => {
  vi.useFakeTimers()
  const { bot, send, options, client, tap } = fixture()
  const key = await bot.continuePrivately(1, 'the original', 'friends')
  await vi.advanceTimersByTimeAsync(600000)
  await send('/start ' + key)
  expect(client.sendMessage.mock.lastCall?.[1]).toContain('expired')
  await send('Friends test')
  const data = client.sendSticker.mock.lastCall?.[3][0][0].callback_data
  options.listCollections.mockResolvedValue([{ id: 'other', name: 'Other', subscribed: true }])
  await tap(data, 2)
  expect(client.sendMessage.mock.lastCall?.[1]).toContain('unavailable')
  expect(options.claimTurn).not.toHaveBeenCalled()
  expect(options.search).toHaveBeenCalledTimes(1)
  const old = await bot.continuePrivately(1, 'test')
  await send('/new')
  await send('/start ' + old)
  expect(client.sendMessage.mock.lastCall?.[1]).toContain('expired')
})

it('resumes a search after subscribing on the original prompt, with no automatic AI calls', async () => {
  const { bot, send, options, client } = fixture()
  const unavailable = { ...collection, subscribed: false }
  options.listCollections.mockResolvedValueOnce([unavailable])
  await send('tired')
  expect(options.search).not.toHaveBeenCalled()
  expect(client.sendMessage.mock.lastCall?.[3][0][0].text).toBe('Subscribe to Friends')
  await bot.resume(1, 99, 'friends', 1)
  await bot.resume(2, 1, 'friends', 2)
  expect(options.search).not.toHaveBeenCalled()
  await bot.resume(1, 1, 'friends', 1)
  await bot.resume(1, 1, 'friends', 1)
  expect(options.search).toHaveBeenCalledExactlyOnceWith(1, ['friends'], 'tired', 0, 3, 'Friends')
  options.listCollections.mockResolvedValueOnce([
    unavailable,
    { id: 'other', name: 'Other', subscribed: true },
  ])
  await send('/ask Friends holding a heart')
  await bot.resume(1, 3, 'friends', 1)
  expect(options.claimTurn).not.toHaveBeenCalled()
  expect(client.sendMessage.mock.lastCall?.[1]).toContain('holding a heart')
  expect(options.search).toHaveBeenCalledOnce()
})

it('asks for a keyword after a bare collection name and keeps the reply in that collection', async () => {
  const { send, options, client } = fixture()
  options.listCollections.mockResolvedValue([
    collection,
    { id: 'other', name: 'Other', subscribed: true },
  ])
  await send('Friends')
  expect(options.browse).not.toHaveBeenCalled()
  expect(client.requestReply.mock.lastCall?.[1]).toContain('Friends')
  await send('sleep', 1, 1)
  expect(options.search).toHaveBeenCalledExactlyOnceWith(1, ['friends'], 'sleep', 0, 3, 'Friends')
  expect(options.claimTurn).not.toHaveBeenCalled()
})

it('carries an inline keyword through Start without adding it to the subscription link', async () => {
  const { bot, client, options } = fixture()
  const signal = new AbortController().signal
  const id = 'c5ee555b-96af-4700-a15e-74a7d24f8f81'
  options.listCollections.mockResolvedValue([{ id, name: 'Friends', subscribed: false }])
  const answerInlineQuery = vi.fn()
  const inline = createTelegramInlineSearch(
    { answerInlineQuery },
    options,
    signal,
    bot.continuePrivately,
  )
  const subscribe = vi.fn(async () => ({ name: 'Friends', created: true }))
  const handle = createTelegramCollections(
    { ...client, editMessageText: vi.fn() },
    { ...options, subscribe, unsubscribe: vi.fn() },
    options.username,
    signal,
    bot,
  )
  inline.receive({ id: 'q', from: { id: 1 }, query: 'Friends sleepy cat', offset: '' })
  await vi.waitFor(() => expect(answerInlineQuery).toHaveBeenCalledOnce(), { timeout: 2000 })
  const key = answerInlineQuery.mock.lastCall?.[1].button.start_parameter
  expect(key).toMatch(/^[A-Za-z0-9_-]{1,64}$/)
  expect(key).not.toContain('sleepy')
  for (const user of [2, 1, 1]) {
    await handle({
      update_id: user,
      message: { text: '/start ' + key, from: { id: user }, chat: { id: user, type: 'private' } },
    })
  }
  expect(client.sendMessage.mock.calls.map((call) => call[3][0][0].switch_inline_query)).toEqual([
    'Friends ',
    'Friends sleepy cat',
    'Friends ',
  ])
  expect(subscribe).toHaveBeenCalledWith('1', id)
  expect(options.claimTurn).not.toHaveBeenCalled()
})

it.each(['/ask', 'Friends'])(
  'continues the %s prompt when the user first needs to subscribe',
  async (text) => {
    const { bot, options, send, client } = fixture()
    options.listCollections.mockResolvedValueOnce([{ ...collection, subscribed: false }])
    await send(text)
    await bot.resume(1, 1, 'friends', 1)
    expect(client.requestReply.mock.lastCall?.[1]).toContain('Friends')
    expect(options.claimTurn).not.toHaveBeenCalled()
    expect(options.search).not.toHaveBeenCalled()
  },
)

it('keeps a full character name that starts with the collection name', async () => {
  const { options, send, repository, decide } = fixture()
  options.listCollections.mockResolvedValue([{ id: 'trains', name: 'Suica', subscribed: true }])
  repository.characters.mockResolvedValue([
    { id: 'adult', name: 'Suica Penguin', aliases: [], species: 'penguin' },
  ])
  await send('/ask Suica Penguin waving')
  expect(repository.scope).toHaveBeenCalledWith(['trains'], ['adult'], [])
  expect(decide.mock.calls[0][0].query).toBe('Suica Penguin waving')
})

it('keeps the retry action even when the final result loses delivery access', async () => {
  const { options, send, client } = fixture()
  options.search.mockResolvedValueOnce([
    { id: 'first', fileId: 'first' },
    { id: 'last', fileId: 'last' },
  ])
  options.deliveryFile.mockResolvedValueOnce('first').mockResolvedValueOnce(undefined)
  await send('tired')
  expect(client.sendSticker).toHaveBeenCalledOnce()
  expect(client.sendMessage.mock.lastCall?.[3][0][0].callback_data).toMatch(/^search:ask:/)
})
