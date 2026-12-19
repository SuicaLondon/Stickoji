import { expect, it, vi } from 'vitest'
import { parseQuery } from '../catalog/telegram-query.js'
import { createTelegramInlineSearch } from './telegram-inline-search.js'

const query = (id: string, user: number, text: string, offset = '') => ({
  id,
  from: { id: user },
  query: text,
  offset,
})

it('matches whole names and preserves case in the remaining query', () => {
  const cats = { id: 'cats', name: 'Cat', subscribed: true }
  const winter = { id: 'winter', name: 'Cat Winter', subscribed: false }
  expect(parseQuery(' ＣＡＴ  winter  SnOw ', [cats, winter])).toEqual({
    target: winter,
    keyword: 'SnOw',
  })
  expect(parseQuery('Caterpillar', [cats])).toEqual({ keyword: 'Caterpillar' })
})

it('debounces per sender and scopes the latest inline query to subscriptions', async () => {
  const client = { answerInlineQuery: vi.fn() }
  const repository = {
    listCollections: vi.fn(async (user: number) => [
      { id: 'cats', name: 'Nekopen', subscribed: user === 1 || user === 4 },
      { id: 'winter', name: 'Nekopen Winter', subscribed: user === 1 || user === 3 },
    ]),
    browse: vi.fn(),
    search: vi.fn(async () => [{ id: 'sticker', fileId: 'telegram-file' }]),
  }
  const stop = new AbortController()
  const inline = createTelegramInlineSearch(client, repository, stop.signal)

  inline.receive(query('superseded', 1, 'Nekopen Winter 耍'))
  inline.receive(query('current', 1, 'nekopen  winter　耍廢'))
  inline.receive(query('unsubscribed', 2, '耍廢'))
  inline.receive(query('named-unsubscribed', 3, 'Nekopen 耍廢'))
  inline.receive(query('unsubscribed-collection', 4, 'Nekopen Winter'))
  await vi.waitFor(() => expect(client.answerInlineQuery).toHaveBeenCalledTimes(4), {
    timeout: 2000,
  })

  expect(repository.search).toHaveBeenCalledExactlyOnceWith(
    1,
    ['winter'],
    '耍廢',
    0,
    9,
    'Nekopen Winter',
  )
  const answers = client.answerInlineQuery.mock.calls.map(([id, answer]) => [id, answer])
  expect(answers).toContainEqual([
    'current',
    {
      results: [{ type: 'sticker', id: 'sticker', sticker_file_id: 'telegram-file' }],
    },
  ])
  expect(answers).toContainEqual([
    'unsubscribed',
    {
      results: [],
      button: { text: 'Browse Collections', start_parameter: 'browse_collections' },
    },
  ])
  expect(answers).toContainEqual([
    'named-unsubscribed',
    {
      results: [],
      button: { text: 'Subscribe to Nekopen', start_parameter: 'sub_cats' },
    },
  ])
  expect(answers).toContainEqual([
    'unsubscribed-collection',
    {
      results: [],
      button: { text: 'Subscribe to Nekopen Winter', start_parameter: 'sub_winter' },
    },
  ])
  expect(repository.browse).not.toHaveBeenCalled()

  stop.abort()
})

it('pages through a named subscription until the sender adds a keyword', async () => {
  const client = { answerInlineQuery: vi.fn() }
  const stickers = Array.from({ length: 9 }, (_, i) => ({ id: String(i), fileId: `file-${i}` }))
  const repository = {
    listCollections: vi.fn(async () => [
      { id: 'cats', name: 'Cat', subscribed: true },
      { id: 'winter', name: 'Cat Winter', subscribed: true },
    ]),
    browse: vi.fn(async (_user: number, _id: string, offset: number, limit: number) =>
      stickers.slice(offset, offset + limit),
    ),
    search: vi.fn(async () => [stickers[2]]),
  }
  const inline = createTelegramInlineSearch(client, repository, new AbortController().signal)
  inline.receive(query('first', 1, ' cat  WINTER '))
  await vi.waitFor(() => expect(client.answerInlineQuery).toHaveBeenCalledOnce())
  expect(repository.browse).toHaveBeenCalledExactlyOnceWith(1, 'winter', 0, 9)
  const first = client.answerInlineQuery.mock.calls[0][1]
  expect(first.results).toHaveLength(8)
  expect(first.next_offset).toBe('8')

  inline.receive(query('more', 1, 'Cat Winter', first.next_offset))
  await vi.waitFor(() => expect(client.answerInlineQuery).toHaveBeenCalledTimes(2))
  expect(repository.browse).toHaveBeenLastCalledWith(1, 'winter', 8, 9)
  expect(client.answerInlineQuery.mock.calls[1][1]).toEqual({
    results: [{ type: 'sticker', id: '8', sticker_file_id: 'file-8' }],
  })
  expect(repository.search).not.toHaveBeenCalled()

  inline.receive(query('filtered', 1, 'Cat Winter sleepy'))
  await vi.waitFor(() => expect(client.answerInlineQuery).toHaveBeenCalledTimes(3))
  expect(repository.search).toHaveBeenCalledExactlyOnceWith(
    1,
    ['winter'],
    'sleepy',
    0,
    9,
    'Cat Winter',
  )
  expect(client.answerInlineQuery.mock.calls[2][1]).toEqual({
    results: [{ type: 'sticker', id: '2', sticker_file_id: 'file-2' }],
  })
})

it('offers other collections for an empty collection without handing off to AI', async () => {
  const client = { answerInlineQuery: vi.fn() }
  const repository = {
    listCollections: vi.fn(async () => [{ id: 'cats', name: 'Cats', subscribed: true }]),
    browse: vi.fn(async () => []),
    search: vi.fn(),
  }
  const handoff = vi.fn()
  const inline = createTelegramInlineSearch(
    client,
    repository,
    new AbortController().signal,
    handoff,
  )
  inline.receive(query('first', 1, 'Cats'))
  inline.receive(query('end', 2, 'Cats', '8'))
  await vi.waitFor(() => expect(client.answerInlineQuery).toHaveBeenCalledTimes(2))
  expect(client.answerInlineQuery).toHaveBeenCalledWith(
    'first',
    {
      results: [],
      button: {
        text: 'No stickers here · Browse collections',
        start_parameter: 'browse_collections',
      },
    },
    expect.any(AbortSignal),
  )
  expect(client.answerInlineQuery).toHaveBeenCalledWith(
    'end',
    { results: [] },
    expect.any(AbortSignal),
  )
  expect(repository.search).not.toHaveBeenCalled()
  expect(handoff).not.toHaveBeenCalled()
})

it('shows subscribed scopes before typing and keeps long names within the button limit', async () => {
  const client = { answerInlineQuery: vi.fn() }
  const repository = {
    listCollections: vi.fn(async () => [
      { id: 'cats', name: 'Cats', subscribed: true },
      { id: 'birds', name: 'Birds', subscribed: false },
      { id: 'dogs', name: 'Dogs', subscribed: true },
      { id: 'long', name: '🎲'.repeat(100), subscribed: true },
    ]),
    browse: vi.fn(),
    search: vi.fn(),
  }
  const inline = createTelegramInlineSearch(client, repository, new AbortController().signal)
  inline.receive(query('empty', 1, ''))
  await vi.waitFor(() => expect(client.answerInlineQuery).toHaveBeenCalledOnce())
  const { text } = client.answerInlineQuery.mock.calls[0][1].button
  expect(text).toMatch(/^Try “sleepy” in Cats, Dogs, 🎲+…$/u)
  expect(Array.from(text)).toHaveLength(48)
  expect(repository.search).not.toHaveBeenCalled()
  expect(repository.browse).not.toHaveBeenCalled()
})

it('hands off only first-page misses, without exposing query words or widening scope', async () => {
  const client = { answerInlineQuery: vi.fn() }
  const repository = {
    listCollections: vi.fn(async () => [
      { id: 'cats', name: 'Cats', subscribed: true },
      { id: 'dogs', name: 'Dogs', subscribed: true },
    ]),
    browse: vi.fn(),
    search: vi.fn(async () => []),
  }
  const handoff = vi.fn(() => 'ask_opaque')
  const inline = createTelegramInlineSearch(
    client,
    repository,
    new AbortController().signal,
    handoff,
  )
  inline.receive(query('first', 1, 'Cats Purring'))
  inline.receive(query('last', 2, 'Dogs barking', '8'))
  await vi.waitFor(() => expect(client.answerInlineQuery).toHaveBeenCalledTimes(2), {
    timeout: 2000,
  })
  expect(handoff).toHaveBeenCalledExactlyOnceWith(1, 'Purring', 'cats')
  expect(repository.search).toHaveBeenCalledWith(2, ['dogs'], 'barking', 8, 9, 'Dogs')
  expect(client.answerInlineQuery).toHaveBeenCalledWith(
    'first',
    {
      results: [],
      button: { text: 'No matches · Try AI in private', start_parameter: 'ask_opaque' },
    },
    expect.any(AbortSignal),
  )
  expect(client.answerInlineQuery).toHaveBeenCalledWith(
    'last',
    { results: [] },
    expect.any(AbortSignal),
  )
})

it('discards a late miss if the user already cleared the query', async () => {
  const client = { answerInlineQuery: vi.fn() }
  let resolve!: (results: []) => void
  const slow = new Promise<[]>((done) => {
    resolve = done
  })
  const repository = {
    listCollections: vi.fn(async () => [{ id: 'cats', name: 'Cats', subscribed: true }]),
    browse: vi.fn(),
    search: vi.fn(() => slow),
  }
  const handoff = vi.fn()
  const inline = createTelegramInlineSearch(
    client,
    repository,
    new AbortController().signal,
    handoff,
  )
  inline.receive(query('typing', 1, 'Purring'))
  await vi.waitFor(() => expect(repository.search).toHaveBeenCalledOnce(), { timeout: 2000 })
  inline.receive(query('cleared', 1, ''))
  resolve([])
  await vi.waitFor(() => expect(client.answerInlineQuery).toHaveBeenCalledOnce())
  expect(client.answerInlineQuery.mock.calls[0][0]).toBe('cleared')
  expect(handoff).not.toHaveBeenCalled()
})

it('debounces across webhook instances and waits for the private handoff and reply', async () => {
  const repository = {
    listCollections: vi.fn(async () => [{ id: 'winter', name: 'Winter', subscribed: false }]),
    browse: vi.fn(),
    search: vi.fn(),
  }
  const handoff = vi.fn(async () => 'retry_opaque')
  let replied = false
  const answerInlineQuery = vi.fn(async () => {
    await new Promise<void>((resolve) => setImmediate(resolve))
    replied = true
    return true as const
  })
  const instance = () =>
    createTelegramInlineSearch(
      { answerInlineQuery },
      repository,
      new AbortController().signal,
      handoff,
    )
  let latest = 1
  const first = instance().receiveWebhook(query('first', 1, 'Wint'), async () => latest === 1)
  latest = 2
  const second = instance().receiveWebhook(
    query('second', 1, 'Winter snowy'),
    async () => latest === 2,
  )
  await Promise.all([first, second])

  expect(repository.listCollections).toHaveBeenCalledOnce()
  expect(repository.search).not.toHaveBeenCalled()
  expect(handoff).toHaveBeenCalledExactlyOnceWith(1, 'snowy', 'winter', 'keyword')
  expect(replied).toBe(true)
  expect(answerInlineQuery).toHaveBeenCalledExactlyOnceWith(
    'second',
    {
      results: [],
      button: { text: 'Subscribe to Winter', start_parameter: 'sub_winter_retry_opaque' },
    },
    expect.any(AbortSignal),
  )
})

it('drops a webhook reply when a newer update arrives during search or handoff', async () => {
  const answerInlineQuery = vi.fn()
  for (const supersededAt of ['hit', 'miss', 'handoff']) {
    let current = true
    const repository = {
      listCollections: async () => [{ id: 'winter', name: 'Winter', subscribed: true }],
      browse: vi.fn(),
      search: async () => {
        if (supersededAt !== 'handoff') current = false
        if (supersededAt === 'hit') return [{ id: 'id', fileId: 'file' }]
        return []
      },
    }
    const handoff = vi.fn(async () => {
      current = false
      return 'retry_opaque'
    })
    const inline = createTelegramInlineSearch(
      { answerInlineQuery },
      repository,
      new AbortController().signal,
      handoff,
    )
    await inline.receiveWebhook(query('old', 1, 'snowy'), async () => current)
    expect(handoff.mock.calls.length > 0).toBe(supersededAt === 'handoff')
    expect(answerInlineQuery).not.toHaveBeenCalled()
  }
})
