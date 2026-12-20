import sharp from 'sharp'
import { expect, it, vi } from 'vitest'
import { createTelegramClient, TelegramApiError } from './client.js'

const token = '123:LOCAL_TEST'

function ok(result: unknown) {
  return Response.json({ ok: true, result })
}

const profile = {
  id: 42,
  type: 'private',
  first_name: 'Sam',
  last_name: 'Test',
  username: 'test_handle',
  photo: { small_file_id: 'small', big_file_id: 'large' },
}

it('returns only a private account name, handle and bounded JPEG thumbnail', async () => {
  const image = await sharp({
    create: { width: 160, height: 160, channels: 3, background: 'green' },
  })
    .jpeg()
    .toBuffer()
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(ok(profile))
    .mockResolvedValueOnce(ok({ file_path: 'photos/avatar.jpg', file_size: image.length }))
    .mockResolvedValueOnce(new Response(new Uint8Array(image)))
  const signal = new AbortController().signal
  const result = await createTelegramClient(token, fetcher).getPrivateProfile('42', signal)
  expect(result).toEqual({
    displayName: 'Sam Test',
    username: 'test_handle',
    photo: expect.stringMatching(/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/),
  })
  const thumbnail = Buffer.from(result.photo!.split(',')[1], 'base64')
  expect(await sharp(thumbnail).metadata()).toMatchObject({ format: 'jpeg', width: 96, height: 96 })
  expect(fetcher.mock.calls.map(([, init]) => init?.body)).toEqual([
    '{"chat_id":42}',
    '{"file_id":"small"}',
    undefined,
  ])
})

it.each([
  { ...profile, id: 99 },
  { ...profile, type: 'group' },
])('ignores photos when Telegram returns a different account or chat type', async (chat) => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(ok(chat))
  const request = createTelegramClient(token, fetcher).getPrivateProfile(
    '42',
    new AbortController().signal,
  )
  await expect(request).rejects.toBeInstanceOf(TelegramApiError)
  expect(fetcher).toHaveBeenCalledTimes(1)
})

it('discards oversized or invalid photos without losing the name', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(ok(profile))
    .mockResolvedValueOnce(ok({ file_path: 'photos/avatar.jpg', file_size: 128 * 1024 + 1 }))
    .mockResolvedValueOnce(ok(profile))
    .mockResolvedValueOnce(ok({ file_path: 'photos/avatar.jpg' }))
    .mockResolvedValueOnce(new Response('<svg/>'))
  const client = createTelegramClient(token, fetcher)
  const signal = new AbortController().signal
  const fallback = { displayName: 'Sam Test', username: 'test_handle', photo: null }
  expect(await client.getPrivateProfile('42', signal)).toEqual(fallback)
  expect(fetcher).toHaveBeenCalledTimes(2)
  expect(await client.getPrivateProfile('42', signal)).toEqual(fallback)
})

it('returns a personalized uncached inline answer with the original sticker file ID', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(ok(true))
  const client = createTelegramClient(token, fetcher)
  const answer = {
    results: [{ type: 'sticker' as const, id: 'result', sticker_file_id: 'original' }],
  }
  await client.answerInlineQuery('query', answer, new AbortController().signal)
  expect(fetcher).toHaveBeenCalledExactlyOnceWith(
    `https://api.telegram.org/bot${token}/answerInlineQuery`,
    expect.objectContaining({
      body: JSON.stringify({
        inline_query_id: 'query',
        is_personal: true,
        cache_time: 0,
        ...answer,
      }),
    }),
  )
})

it('retains the reply target when a user refines a private sticker search', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(
    ok([
      {
        update_id: 2,
        message: {
          chat: { id: 1, type: 'private' },
          from: { id: 1 },
          text: 'animated',
          reply_to_message: { message_id: 42 },
        },
      },
    ]),
  )
  const [update] = await createTelegramClient(token, fetcher).getUpdates(
    undefined,
    new AbortController().signal,
  )
  expect(update.message?.reply_to_message?.message_id).toBe(42)
})

it('sends a private sticker using its Telegram file ID', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(ok({ message_id: 2 }))
  await createTelegramClient(token, fetcher).sendSticker(
    13,
    'stored-file',
    new AbortController().signal,
  )
  expect(fetcher).toHaveBeenCalledExactlyOnceWith(
    `https://api.telegram.org/bot${token}/sendSticker`,
    expect.objectContaining({ body: JSON.stringify({ chat_id: 13, sticker: 'stored-file' }) }),
  )
})

it('loads a regular sticker set from the Bot API and retains original file identities', async () => {
  const set = {
    name: 'sample_pack',
    title: 'Sample Pack',
    sticker_type: 'regular',
    stickers: [
      {
        file_id: 'original',
        file_unique_id: 'unique',
        is_animated: false,
        is_video: true,
        emoji: '🚆',
      },
    ],
  }
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(ok(set))
  const client = createTelegramClient(token, fetcher)
  await expect(client.getStickerSet('sample_pack')).resolves.toEqual(set)
  expect(fetcher).toHaveBeenCalledExactlyOnceWith(
    `https://api.telegram.org/bot${token}/getStickerSet`,
    expect.objectContaining({
      method: 'POST',
      body: '{"name":"sample_pack"}',
      headers: { 'content-type': 'application/json' },
      redirect: 'error',
    }),
  )
})

it('downloads the unmodified original through the getFile path', async () => {
  const bytes = new Uint8Array([17, 18, 19])
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(ok({ file_path: 'stickers/file_1.webp', file_size: bytes.length }))
    .mockResolvedValueOnce(new Response(bytes))
  const client = createTelegramClient(token, fetcher)
  await expect(client.downloadSticker('original')).resolves.toEqual(Buffer.from(bytes))
  expect(fetcher).toHaveBeenNthCalledWith(
    1,
    `https://api.telegram.org/bot${token}/getFile`,
    expect.objectContaining({ body: '{"file_id":"original"}', redirect: 'error' }),
  )
  expect(fetcher).toHaveBeenNthCalledWith(
    2,
    `https://api.telegram.org/file/bot${token}/stickers/file_1.webp`,
    expect.objectContaining({ redirect: 'error' }),
  )
})

it('keeps Telegram status codes while sanitizing external error details', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json(
        { ok: false, error_code: 400, description: `Sensitive detail ${token}` },
        { status: 400 },
      ),
    )
    .mockRejectedValueOnce(new Error(`Failed to connect with ${token}`))
  const client = createTelegramClient(token, fetcher)
  await expect(client.getStickerSet('unknown')).rejects.toMatchObject({
    operation: 'getStickerSet',
    statusCode: 400,
    message: 'Telegram getStickerSet request failed.',
  })
  await expect(client.downloadSticker('original')).rejects.toMatchObject({
    operation: 'getFile',
    message: 'Telegram getFile request failed.',
  })
})

it.each(['https://other.example/file', '../file.webp', 'stickers/%2e%2e/file.webp'])(
  'refuses the unsafe download path %s',
  async (file_path) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(ok({ file_path }))
    const client = createTelegramClient(token, fetcher)
    await expect(client.downloadSticker('original')).rejects.toBeInstanceOf(TelegramApiError)
    expect(fetcher).toHaveBeenCalledTimes(1)
  },
)

it('bounds the download while reading a response without a size header', async () => {
  const cancel = vi.fn()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(16 * 1024 * 1024))
      controller.enqueue(new Uint8Array([1]))
    },
    cancel,
  })
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(ok({ file_path: 'stickers/file_1.webp' }))
    .mockResolvedValueOnce(new Response(stream))
  const client = createTelegramClient(token, fetcher)
  await expect(client.downloadSticker('original')).rejects.toMatchObject({
    operation: 'downloadSticker',
  })
  expect(cancel).toHaveBeenCalledOnce()
})

it('observes cancellation and rejects invalid response shapes', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementationOnce(async (_url, init) => {
      init?.signal?.throwIfAborted()
      return ok({})
    })
    .mockResolvedValueOnce(ok({ name: 'sample_pack', stickers: [] }))
  const client = createTelegramClient(token, fetcher)
  const stop = new AbortController()
  stop.abort()
  await expect(client.getStickerSet('sample_pack', stop.signal)).rejects.toBeInstanceOf(
    TelegramApiError,
  )
  await expect(client.getStickerSet('sample_pack')).rejects.toBeInstanceOf(TelegramApiError)
})

it('updates the original private menu, shows search activity and attaches actions to a sticker', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(ok({ message_id: 7 }))
    .mockResolvedValueOnce(ok(true))
    .mockResolvedValueOnce(ok({ message_id: 8 }))
  const client = createTelegramClient(token, fetcher)
  const signal = new AbortController().signal
  const buttons = [[{ text: 'Ask AI', callback_data: 'search:enable' }]]
  const reply_markup = { inline_keyboard: buttons }
  await client.editMessageText(1, 7, 'Saved', signal, buttons)
  await client.choosingSticker(1, signal)
  await client.sendSticker(1, 'file', signal, buttons)
  expect(
    fetcher.mock.calls.map(([url, init]) => [
      String(url).split('/').at(-1),
      JSON.parse(String(init?.body)),
    ]),
  ).toEqual([
    ['editMessageText', { chat_id: 1, message_id: 7, text: 'Saved', reply_markup }],
    ['sendChatAction', { chat_id: 1, action: 'choose_sticker' }],
    ['sendSticker', { chat_id: 1, sticker: 'file', reply_markup }],
  ])
})
