import { expect, it, vi } from 'vitest'
import { createTelegramBotImport } from './telegram-bot-import.js'

const collection = { id: 'f6e8d0a3-980d-4ebf-9417-12cde6b343ea', name: 'Cats' }
const other = { id: '9b83a953-6019-4c30-935d-0933c5267b32', name: 'Penguins' }
const admin = { id: 1 }
const privateChat = { id: 1, type: 'private' }
const sticker = { set_name: 'CatsSet' }

it('keeps a hosted import prompt waiting when Telegram retries an older sticker', async () => {
  const claim = vi.fn(async () => true)
  const imports = {
    save: vi.fn(),
    find: vi.fn().mockResolvedValue({
      state: { sender: { chatId: 1, updateId: 10 }, stage: 'waiting', messageId: 3, collection },
      claim,
    }),
  }
  const importIntoCollection = vi.fn().mockResolvedValue({
    ok: true,
    value: { name: 'Sample', setId: 'set', stickerIds: ['one'], queued: 0 },
  })
  const client = { sendMessage: vi.fn(), answerCallbackQuery: vi.fn() }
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

it('imports only the authorized next sticker after collection selection', async () => {
  const signal = new AbortController().signal
  let messageId = 0
  const client = {
    sendMessage: vi.fn(async () => ({ message_id: ++messageId })),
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
    'Choose a collection, then send one sticker to import its entire set.',
    signal,
    [
      [{ text: 'Cats', callback_data: `import:${collection.id}` }],
      [{ text: 'Penguins', callback_data: `import:${other.id}` }],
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
  await handle({ update_id: 10, message: { chat: privateChat, from: admin, sticker } })
  expect(importIntoCollection).toHaveBeenCalledExactlyOnceWith(
    'CatsSet',
    collection.id,
    signal,
    undefined,
  )
  expect(client.sendMessage).toHaveBeenLastCalledWith(
    privateChat.id,
    'Added Cats Set to Cats. Stickers: 2. Analysis jobs queued: 0. Open the dashboard to analyze this set.',
    signal,
  )

  await handle({ update_id: 11, message: { chat: privateChat, from: admin, text: '/import' } })
  expect(client.sendMessage).toHaveBeenLastCalledWith(
    privateChat.id,
    'Send one sticker now to import its entire set into Cats. Use /cancel to stop.',
    signal,
    [[{ text: 'Choose another collection', callback_data: 'import:choose' }]],
  )
  await handle({ update_id: 12, message: { chat: privateChat, from: admin, text: '/cancel' } })
  await handle({ update_id: 13, message: { chat: privateChat, from: admin, sticker } })
  expect(listCollections).toHaveBeenCalledTimes(2)
  expect(importIntoCollection).toHaveBeenCalledTimes(1)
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
  const press = (id: number, data: string, sender = id) =>
    handle({
      update_id: ++update,
      callback_query: {
        id: 'callback',
        data: 'import:' + data,
        from: { id: sender },
        message: { chat: chat(id), message_id: 1 },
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
    'Send one sticker now to import its entire set into Cats. Use /cancel to stop.',
    signal,
    undefined,
  )
  await handle({ update_id: 2, message: { chat: privateChat, from: admin, sticker } })
  expect(importIntoCollection).toHaveBeenCalledExactlyOnceWith('CatsSet', collection.id, signal, {
    userId: '1',
    grantId: 'grant-a',
  })
  expect(client.sendMessage).toHaveBeenLastCalledWith(
    privateChat.id,
    'Added Cats Set to Cats. Stickers: 1.',
    signal,
  )
})

it('rejects pending prompts after revocation, re-invitation or an access check failure', async () => {
  const signal = new AbortController().signal
  let messageId = 0
  const client = {
    sendMessage: vi.fn(async () => ({ message_id: ++messageId })),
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
