import { expect, it, onTestFinished, vi } from 'vitest'
import { TelegramApiError, type createTelegramClient } from '../platform/telegram/client.js'
import { createTelegramBotImport } from './telegram-bot-import.js'

const collection = { id: 'f6e8d0a3-980d-4ebf-9417-12cde6b343ea', name: 'Cats' }
const other = { id: '9b83a953-6019-4c30-935d-0933c5267b32', name: 'Penguins' }
const admin = { id: 1 }
const privateChat = { id: 1, type: 'private' }
const sticker = { set_name: 'CatsSet' }

const imported = {
  ok: true,
  value: { name: 'Cats Set', setId: 'set', stickerIds: ['one'], queued: 0 },
}
const added = 'Added Cats Set to Cats. Stickers: 1.'
const receiptButtons = [
  [
    { text: 'Change collection', callback_data: 'import:choose' },
    { text: 'Done', callback_data: 'import:done' },
  ],
]

async function importSession(manageSets = false) {
  vi.useFakeTimers()
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const signal = new AbortController().signal
  const client = {
    sendMessage: vi.fn().mockResolvedValue({ message_id: 42 }),
    editMessageText: vi.fn().mockResolvedValue({ message_id: 42 }),
    answerCallbackQuery: vi.fn(),
  }
  const importIntoCollection = vi.fn().mockResolvedValue(imported)
  const handle = createTelegramBotImport(
    client,
    {
      ownerIds: new Set(),
      adminGrant: async () => 'grant-a',
      username: 'SampleBot',
      listCollections: async () => [collection],
      importIntoCollection,
      manageSets,
    },
    signal,
  )
  await handle({ update_id: 1, message: { chat: privateChat, from: admin, text: '/import' } })
  client.sendMessage.mockClear()
  const sendSticker = () =>
    handle({ update_id: 2, message: { chat: privateChat, from: admin, sticker } })
  return { client, signal, importIntoCollection, sendSticker }
}

it.each([0, 1500])('keeps the optional analysis preview on a %i ms import receipt', async (ms) => {
  const { client, signal, importIntoCollection, sendSticker } = await importSession(true)
  importIntoCollection.mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
    return imported
  })
  const done = sendSticker()
  await vi.advanceTimersByTimeAsync(ms)
  await done
  const buttons = [
    [{ text: 'Analyze set…', callback_data: 'manage:preview:' + imported.value.setId }],
    ...receiptButtons,
  ]
  const receipt = expect.stringContaining(added)
  if (ms > 1000)
    expect(client.editMessageText).toHaveBeenCalledExactlyOnceWith(1, 42, receipt, signal, buttons)
  else expect(client.sendMessage).toHaveBeenCalledExactlyOnceWith(1, receipt, signal, buttons)
  expect(importIntoCollection).toHaveBeenCalledOnce()
})

it('sends only a receipt for a fast import', async () => {
  const { client, signal, sendSticker } = await importSession()
  await sendSticker()
  await vi.advanceTimersByTimeAsync(2000)
  expect(client.sendMessage).toHaveBeenCalledExactlyOnceWith(
    1,
    expect.stringContaining(added),
    signal,
    receiptButtons,
  )
  expect(client.editMessageText).not.toHaveBeenCalled()
})

it.each([
  { result: imported, text: added },
  { result: { ok: false, reason: 'upstream' }, text: 'Telegram could not provide' },
])('updates the one-second notice with "$text" and import controls', async ({ result, text }) => {
  const { client, signal, importIntoCollection, sendSticker } = await importSession()
  importIntoCollection.mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, 14000))
    return result
  })
  const done = sendSticker()
  await vi.advanceTimersByTimeAsync(999)
  expect(client.sendMessage).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(client.sendMessage).toHaveBeenCalledExactlyOnceWith(
    1,
    'Importing CatsSet into Cats…',
    expect.any(AbortSignal),
  )
  expect(client.editMessageText).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(13000)
  await done
  expect(client.sendMessage).toHaveBeenCalledOnce()
  expect(client.editMessageText).toHaveBeenCalledExactlyOnceWith(
    1,
    42,
    expect.stringContaining(text),
    signal,
    receiptButtons,
  )
  expect(importIntoCollection).toHaveBeenCalledOnce()
})

it('waits for an in-flight notice and retries a throttled edit on the same message', async () => {
  const { client, importIntoCollection, sendSticker } = await importSession()
  importIntoCollection.mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1100))
    return imported
  })
  client.sendMessage.mockImplementationOnce(async () => {
    await new Promise((resolve) => setTimeout(resolve, 300))
    return { message_id: 99 }
  })
  client.editMessageText.mockRejectedValueOnce(new TelegramApiError('editMessageText', 429, 1))
  const done = sendSticker()
  await vi.advanceTimersByTimeAsync(1200)
  expect(client.editMessageText).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1200)
  await done
  expect(client.editMessageText.mock.calls.map((call) => call[1])).toEqual([99, 99])
  expect(client.sendMessage).toHaveBeenCalledOnce()
  expect(importIntoCollection).toHaveBeenCalledOnce()
})

it.each(['sendMessage', 'editMessageText'] as const)(
  'falls back to a receipt if %s fails without importing again',
  async (method) => {
    const { client, signal, importIntoCollection, sendSticker } = await importSession()
    client[method].mockRejectedValueOnce(new Error())
    importIntoCollection.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2000))
      return imported
    })
    const done = sendSticker()
    await vi.advanceTimersByTimeAsync(2000)
    await done
    expect(client.sendMessage).toHaveBeenCalledTimes(2)
    expect(client.sendMessage).toHaveBeenLastCalledWith(
      1,
      expect.stringContaining(added),
      signal,
      receiptButtons,
    )
    expect(importIntoCollection).toHaveBeenCalledOnce()
  },
)

it.each(['owner', 'admin'])('guides an %s when no collections exist', async (role) => {
  const signal = new AbortController().signal
  const client = { sendMessage: vi.fn(), editMessageText: vi.fn(), answerCallbackQuery: vi.fn() }
  const options = {
    ownerIds: new Set(role === 'owner' ? ['1'] : []),
    adminGrant: async () => 'grant-a',
    username: 'SampleBot',
    listCollections: async () => [],
    importIntoCollection: vi.fn(),
  }
  const update = { update_id: 1, message: { chat: privateChat, from: admin, text: '/import' } }
  const hosted = createTelegramBotImport(
    client,
    { ...options, dashboardOrigin: 'https://stickoji.example' },
    signal,
  )
  await hosted(update)
  expect(client.sendMessage).toHaveBeenCalledExactlyOnceWith(
    privateChat.id,
    'Create a collection in the dashboard, then send /import again.',
    signal,
    [[{ text: 'Open Collections', url: 'https://stickoji.example/#/collections' }]],
  )

  const local = createTelegramBotImport(client, options, signal)
  await local(update)
  expect(client.sendMessage).toHaveBeenLastCalledWith(
    privateChat.id,
    role === 'owner'
      ? 'Create a collection in the dashboard first.'
      : 'Ask an owner to create a collection first.',
    signal,
  )
})

it('keeps a hosted import prompt waiting when Telegram retries an older sticker', async () => {
  const claim = vi.fn(async () => true)
  const imports = {
    save: vi.fn(),
    find: vi.fn().mockResolvedValue({
      state: { sender: { chatId: 1, updateId: 10 }, stage: 'batch', messageId: 3, collection },
      claim,
    }),
  }
  const importIntoCollection = vi.fn().mockResolvedValue({
    ok: true,
    value: { name: 'Sample', setId: 'set', stickerIds: ['one'], queued: 0 },
  })
  const client = { sendMessage: vi.fn(), editMessageText: vi.fn(), answerCallbackQuery: vi.fn() }
  const handle = createTelegramBotImport(
    client,
    {
      imports,
      ownerIds: new Set(['1']),
      adminGrant: vi.fn(),
      username: 'SampleBot',
      listCollections: async () => [collection],
      importIntoCollection,
    },
    new AbortController().signal,
  )
  const message = { chat: privateChat, from: admin, sticker }
  await handle({ update_id: 9, message })
  await handle({ update_id: 10, message })
  expect(claim).not.toHaveBeenCalled()
  expect(importIntoCollection).not.toHaveBeenCalled()
  await handle({ update_id: 11, message })
  expect(claim).toHaveBeenCalledOnce()
  expect(importIntoCollection).toHaveBeenCalledOnce()
})

it('keeps a collection open for consecutive sets until cancelled or restarted', async () => {
  const signal = new AbortController().signal
  let messageId = 0
  const client = {
    sendMessage: vi.fn(async () => ({ message_id: ++messageId })),
    editMessageText: vi.fn(),
    answerCallbackQuery: vi.fn(async () => true as const),
  }
  const listCollections = vi.fn(async () => [collection, other])
  const adminGrant = vi.fn(async () => undefined)
  const importIntoCollection = vi.fn().mockResolvedValue({
    ok: true,
    value: { name: 'Cats Set', setId: 'set', stickerIds: ['one', 'two'], queued: 0 },
  })
  const handle = createTelegramBotImport(
    client,
    {
      ownerIds: new Set([String(admin.id)]),
      adminGrant,
      username: 'SampleBot',
      listCollections,
      importIntoCollection,
    },
    signal,
  )

  await handle({ update_id: 1, message: { chat: privateChat, from: admin, sticker } })
  await handle({
    update_id: 2,
    message: { chat: { id: 2, type: 'private' }, from: { id: 2 }, text: '/import' },
  })
  await handle({
    update_id: 3,
    message: { chat: { id: -1, type: 'group' }, from: admin, text: '/import' },
  })
  expect(listCollections).not.toHaveBeenCalled()
  expect(importIntoCollection).not.toHaveBeenCalled()

  await handle({ update_id: 4, message: { chat: privateChat, from: admin, text: '/import' } })
  expect(client.sendMessage).toHaveBeenLastCalledWith(
    privateChat.id,
    'Choose a collection (2)\nCats · Penguins',
    signal,
    [
      [
        { text: 'Cats', callback_data: `import:${collection.id}` },
        { text: 'Penguins', callback_data: `import:${other.id}` },
      ],
    ],
  )
  const button = {
    id: 'callback',
    data: `import:${collection.id}`,
    message: { chat: privateChat, message_id: 2 },
  }
  await handle({ update_id: 5, callback_query: { ...button, from: { id: 2 } } })
  await handle({ update_id: 6, message: { chat: privateChat, from: admin, sticker } })
  expect(importIntoCollection).not.toHaveBeenCalled()

  await handle({ update_id: 7, callback_query: { ...button, from: admin } })
  await handle({ update_id: 8, message: { chat: privateChat, from: { id: 2 }, sticker } })
  await handle({ update_id: 9, message: { chat: privateChat, from: admin, sticker } })
  await handle({
    update_id: 10,
    message: { chat: privateChat, from: admin, sticker: { set_name: 'SecondSet' } },
  })
  expect(importIntoCollection).toHaveBeenNthCalledWith(
    1,
    'CatsSet',
    collection.id,
    signal,
    undefined,
  )
  expect(importIntoCollection).toHaveBeenNthCalledWith(
    2,
    'SecondSet',
    collection.id,
    signal,
    undefined,
  )
  expect(client.sendMessage).toHaveBeenLastCalledWith(
    privateChat.id,
    expect.stringContaining('Added Cats Set to Cats. Stickers: 2.'),
    signal,
    [
      [
        { text: 'Change collection', callback_data: 'import:choose' },
        { text: 'Done', callback_data: 'import:done' },
      ],
    ],
  )

  await handle({ update_id: 11, message: { chat: privateChat, from: admin, text: '/import' } })
  expect(client.sendMessage).toHaveBeenLastCalledWith(
    privateChat.id,
    expect.stringContaining('Cats · Penguins'),
    signal,
    expect.any(Array),
  )
  await handle({ update_id: 12, message: { chat: privateChat, from: admin, text: '/cancel' } })
  await handle({ update_id: 13, message: { chat: privateChat, from: admin, sticker } })
  expect(importIntoCollection).toHaveBeenCalledTimes(2)
  expect(adminGrant).toHaveBeenCalledExactlyOnceWith('2')
})

it('isolates owners with overlapping private import prompts and matching message IDs', async () => {
  const signal = new AbortController().signal
  const prompts = new Map<number, number>()
  const client = {
    sendMessage: vi.fn(async (chatId: number) => {
      const message_id = (prompts.get(chatId) ?? 0) + 1
      prompts.set(chatId, message_id)
      return { message_id }
    }),
    editMessageText: vi.fn(),
    answerCallbackQuery: vi.fn(async () => true as const),
  }
  const importIntoCollection = vi.fn().mockResolvedValue({
    ok: true,
    value: { name: 'Set', setId: 'set', stickerIds: ['one'], queued: 0 },
  })
  const handle = createTelegramBotImport(
    client,
    {
      ownerIds: new Set(['1', '2']),
      adminGrant: vi.fn(),
      username: 'SampleBot',
      listCollections: async () => [collection, other],
      importIntoCollection,
    },
    signal,
  )
  let update = 0
  const chat = (id: number) => ({ id, type: 'private' })
  const send = (id: number, content: { text: string } | { sticker: typeof sticker }, sender = id) =>
    handle({
      update_id: ++update,
      message: { chat: chat(id), from: { id: sender }, ...content },
    })
  const press = (id: number, data: string, sender = id, messageId = 1) =>
    handle({
      update_id: ++update,
      callback_query: {
        id: 'callback',
        data: 'import:' + data,
        from: { id: sender },
        message: { chat: chat(id), message_id: messageId },
      },
    })

  await send(1, { text: '/import' })
  await send(2, { text: '/import' })
  await press(1, other.id, 2)
  expect(client.sendMessage).toHaveBeenCalledTimes(2)
  await press(1, collection.id)
  await press(2, other.id)
  await press(2, 'choose') // A stale button from the first prompt.
  await send(1, { sticker }, 2)
  await send(1, { text: '/cancel' })
  await send(1, { sticker })
  expect(importIntoCollection).not.toHaveBeenCalled()
  await send(2, { sticker })
  expect(importIntoCollection).toHaveBeenCalledExactlyOnceWith(
    'CatsSet',
    other.id,
    signal,
    undefined,
  )
  await send(1, { text: '/import' })
  await press(1, collection.id, 1, prompts.get(1))
  await send(1, { sticker })
  expect(importIntoCollection).toHaveBeenNthCalledWith(
    2,
    'CatsSet',
    collection.id,
    signal,
    undefined,
  )
})

it('uses the only collection immediately when an administrator sends /import', async () => {
  const signal = new AbortController().signal
  const client = {
    sendMessage: vi.fn(async () => ({ message_id: 1 })),
    editMessageText: vi.fn(),
    answerCallbackQuery: vi.fn(async () => true as const),
  }
  const importIntoCollection = vi.fn().mockResolvedValue({
    ok: true,
    value: { name: 'Cats Set', setId: 'set', stickerIds: ['one'], queued: 0 },
  })
  const handle = createTelegramBotImport(
    client,
    {
      ownerIds: new Set(),
      adminGrant: async () => 'grant-a',
      username: 'SampleBot',
      listCollections: async () => [collection],
      importIntoCollection,
    },
    signal,
  )

  await handle({ update_id: 1, message: { chat: privateChat, from: admin, text: '/import' } })
  expect(client.sendMessage).toHaveBeenCalledExactlyOnceWith(
    privateChat.id,
    expect.stringContaining('Importing into Cats.'),
    signal,
    expect.any(Array),
  )
  await handle({ update_id: 2, message: { chat: privateChat, from: admin, sticker } })
  expect(importIntoCollection).toHaveBeenCalledExactlyOnceWith('CatsSet', collection.id, signal, {
    userId: '1',
    grantId: 'grant-a',
  })
  expect(client.sendMessage).toHaveBeenLastCalledWith(
    privateChat.id,
    expect.stringContaining('Added Cats Set to Cats. Stickers: 1.'),
    signal,
    expect.any(Array),
  )
})

it('rejects pending prompts after revocation, re-invitation or an access check failure', async () => {
  const signal = new AbortController().signal
  let messageId = 0
  const client = {
    sendMessage: vi.fn(async () => ({ message_id: ++messageId })),
    editMessageText: vi.fn(),
    answerCallbackQuery: vi.fn(async () => true as const),
  }
  const adminGrant = vi.fn<() => Promise<string | undefined>>().mockResolvedValue('grant-a')
  const importIntoCollection = vi.fn()
  const handle = createTelegramBotImport(
    client,
    {
      ownerIds: new Set(),
      adminGrant,
      username: 'SampleBot',
      listCollections: async () => [collection, other],
      importIntoCollection,
    },
    signal,
  )
  let update = 0
  const send = (content: { text: string } | { sticker: typeof sticker }) =>
    handle({ update_id: ++update, message: { chat: privateChat, from: admin, ...content } })
  const select = () =>
    handle({
      update_id: ++update,
      callback_query: {
        id: 'callback',
        from: admin,
        data: 'import:' + collection.id,
        message: { chat: privateChat, message_id: messageId },
      },
    })

  await send({ sticker })
  await send({ text: '/import' })
  await send({ text: 'cats' })
  expect(adminGrant).toHaveBeenCalledTimes(1)
  adminGrant.mockResolvedValue('grant-b')
  await select()
  expect(client.sendMessage).toHaveBeenLastCalledWith(
    1,
    expect.stringContaining('access changed'),
    signal,
  )
  await send({ sticker })

  await send({ text: '/import' })
  await select()
  adminGrant.mockResolvedValueOnce(undefined)
  await send({ sticker })
  expect(client.sendMessage).toHaveBeenLastCalledWith(
    1,
    expect.stringContaining('Only an administrator'),
    signal,
  )
  await send({ sticker })

  await send({ text: '/import' })
  await select()
  adminGrant.mockResolvedValue('grant-c')
  await send({ sticker })
  expect(client.sendMessage).toHaveBeenLastCalledWith(
    1,
    expect.stringContaining('access changed'),
    signal,
  )

  await send({ text: '/import' })
  await select()
  adminGrant.mockRejectedValueOnce(new Error('Database unavailable'))
  await send({ text: '/cancel' })
  expect(client.sendMessage).toHaveBeenLastCalledWith(
    1,
    expect.stringContaining('Could not verify'),
    signal,
  )
  await send({ sticker })
  expect(importIntoCollection).not.toHaveBeenCalled()
})

function batchFixture() {
  const signal = new AbortController().signal
  let messageId = 0
  let update = 0
  const client = {
    sendMessage: vi.fn<ReturnType<typeof createTelegramClient>['sendMessage']>(async () => ({
      message_id: ++messageId,
    })),
    editMessageText: vi.fn(),
    answerCallbackQuery: vi.fn(async () => true as const),
  }
  const listCollections = vi.fn().mockResolvedValue([collection, other])
  const adminGrant = vi.fn().mockResolvedValue('grant-a')
  const importIntoCollection = vi.fn().mockResolvedValue({
    ok: true,
    value: { name: 'Set', stickerIds: ['one'], queued: 0 },
  })
  const handle = createTelegramBotImport(
    client,
    {
      ownerIds: new Set(),
      adminGrant,
      username: 'SampleBot',
      listCollections,
      importIntoCollection,
    },
    signal,
  )
  const send = (content: { text: string } | { sticker: { set_name?: string } }) =>
    handle({ update_id: ++update, message: { chat: privateChat, from: admin, ...content } })
  const press = (action: string, id = messageId) =>
    handle({
      update_id: ++update,
      callback_query: {
        id: 'callback',
        data: 'import:' + action,
        from: admin,
        message: { chat: privateChat, message_id: id },
      },
    })
  return { client, send, press, listCollections, adminGrant, importIntoCollection }
}

it('refreshes deleted choices and never redirects stickers to a remaining collection', async () => {
  const { client, send, press, listCollections, importIntoCollection } = batchFixture()
  await send({ text: '/import' })
  listCollections.mockResolvedValue([other])
  await press(collection.id)
  expect(client.sendMessage.mock.lastCall?.[1]).toContain('no longer available')
  await send({ sticker })
  expect(importIntoCollection).not.toHaveBeenCalled()
  await press(other.id)
  listCollections.mockResolvedValue([collection])
  await send({ sticker })
  expect(client.sendMessage.mock.lastCall?.[1]).toContain('no longer available')
  expect(importIntoCollection).not.toHaveBeenCalled()
  await press(collection.id)
  await send({ sticker })
  expect(importIntoCollection.mock.calls.map((call) => call[1])).toEqual([collection.id])
})

it('switches collections and ignores controls from earlier batches', async () => {
  const { client, send, press, importIntoCollection } = batchFixture()
  await send({ text: '/import' })
  await press(collection.id)
  await send({ sticker })
  await press('choose')
  await send({ sticker })
  await press(other.id)
  await press('done', 3)
  await send({ sticker })
  client.answerCallbackQuery.mockRejectedValueOnce(new Error('Callback expired'))
  await press('done')
  expect(client.sendMessage.mock.lastCall?.[1]).toContain('Import finished')
  await send({ sticker })
  expect(importIntoCollection.mock.calls.map((call) => call[1])).toEqual([collection.id, other.id])
})

it('keeps failed sets retryable and rechecks the admin grant after a success', async () => {
  const { send, press, client, importIntoCollection, adminGrant } = batchFixture()
  await send({ text: '/import' })
  await press(collection.id)
  await send({ sticker: {} })
  expect(client.sendMessage.mock.lastCall?.[1]).toContain('does not belong')
  importIntoCollection.mockResolvedValueOnce({ ok: false, reason: 'upstream' })
  await send({ sticker })
  expect(client.sendMessage.mock.lastCall?.[1]).toContain('could not provide')
  await send({ sticker })
  expect(client.sendMessage.mock.lastCall?.[1]).toContain('Added')
  adminGrant.mockResolvedValue(undefined)
  await send({ sticker })
  expect(client.sendMessage.mock.lastCall?.[1]).toContain('Only an administrator')
  expect(importIntoCollection).toHaveBeenCalledTimes(2)
})

it('closes after ten idle minutes measured from the last sticker', async () => {
  vi.useFakeTimers()
  try {
    const { send, press, importIntoCollection } = batchFixture()
    await send({ text: '/import' })
    await press(collection.id)
    vi.advanceTimersByTime(9 * 60_000)
    await send({ sticker })
    vi.advanceTimersByTime(9 * 60_000)
    await send({ sticker })
    vi.advanceTimersByTime(10 * 60_000)
    await send({ sticker })
    expect(importIntoCollection).toHaveBeenCalledTimes(2)
  } finally {
    vi.useRealTimers()
  }
})
