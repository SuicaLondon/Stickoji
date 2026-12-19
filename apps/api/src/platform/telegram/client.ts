import { z } from 'zod'

const origin = 'https://api.telegram.org'
const requestTimeout = 15_000
const metadataLimit = 1024 * 1024
const stickerLimit = 16 * 1024 * 1024

const stickerSet = z.object({
  name: z.string().min(1),
  title: z.string().min(1),
  sticker_type: z.enum(['regular', 'mask', 'custom_emoji']),
  stickers: z.array(
    z.object({
      file_id: z.string().min(1),
      file_unique_id: z.string().min(1),
      is_animated: z.boolean(),
      is_video: z.boolean(),
      emoji: z.string().optional(),
    }),
  ),
})

const file = z.object({
  file_path: z.string().min(1),
  file_size: z.int().nonnegative().optional(),
})

const bot = z.object({
  username: z.string().regex(/^[a-z0-9_]+$/i),
  supports_inline_queries: z.boolean().optional(),
})
const chat = z.object({ id: z.int(), type: z.string() })
const sender = z.object({
  id: z.int().positive(),
  is_bot: z.boolean().optional(),
  first_name: z.string().optional(),
  last_name: z.string().optional(),
  username: z.string().optional(),
})
const updates = z.array(
  z.object({
    update_id: z.int().nonnegative(),
    message: z
      .object({
        chat,
        from: sender.optional(),
        text: z.string().optional(),
        reply_to_message: z
          .object({
            message_id: z.int().optional(),
            from: z.object({ username: z.string().optional() }).optional(),
            text: z.string().optional(),
          })
          .optional(),
        sticker: z.object({ set_name: z.string().optional() }).optional(),
      })
      .optional(),
    callback_query: z
      .object({
        id: z.string(),
        from: sender,
        message: z.object({ chat, message_id: z.int() }).optional(),
        data: z.string().optional(),
      })
      .optional(),
    inline_query: z
      .object({ id: z.string(), from: sender, query: z.string(), offset: z.string() })
      .optional(),
  }),
)
const sentMessage = z.object({ message_id: z.int() })
export const telegramUpdate = updates.element
const allowedUpdates = ['message', 'callback_query', 'inline_query']

const envelope = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), result: z.unknown() }),
  z.object({
    ok: z.literal(false),
    error_code: z.int().optional(),
    parameters: z.object({ retry_after: z.int().positive().optional() }).optional(),
  }),
])

export type TelegramStickerSet = z.infer<typeof stickerSet>
export type TelegramUpdate = z.infer<typeof updates>[number]
export type TelegramButtons = ({ text: string } & (
  { callback_data: string } | { url: string } | { switch_inline_query: string }
))[][]
export type TelegramInlineAnswer = {
  results: { type: 'sticker'; id: string; sticker_file_id: string }[]
  button?: { text: string; start_parameter: string }
  next_offset?: string
}

type ApiOperation =
  | 'getStickerSet'
  | 'getFile'
  | 'getMe'
  | 'getUpdates'
  | 'setWebhook'
  | 'deleteWebhook'
  | 'getWebhookInfo'
  | 'sendMessage'
  | 'editMessageText'
  | 'sendChatAction'
  | 'sendSticker'
  | 'answerCallbackQuery'
  | 'answerInlineQuery'
  | 'setMySettings'

export class TelegramApiError extends Error {
  constructor(
    readonly operation: ApiOperation | 'downloadSticker',
    readonly statusCode?: number,
    readonly retryAfterSeconds?: number,
  ) {
    super(`Telegram ${operation} request failed.`)
    this.name = 'TelegramApiError'
  }
}

function deadline(signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(requestTimeout)
  if (signal) return AbortSignal.any([signal, timeout])
  return timeout
}

function safeFilePath(path: string) {
  return path
    .split('/')
    .every((part) => /^[a-z0-9_.-]+$/i.test(part) && part !== '.' && part !== '..')
}

async function readBody(response: Response, limit: number) {
  const reader = response.body?.getReader()
  if (!reader) throw new Error('Response body is missing.')
  const chunks: Uint8Array[] = []
  let size = 0
  let finished = false
  try {
    if (Number(response.headers.get('content-length')) > limit) {
      throw new Error('Response exceeds the size limit.')
    }
    for (;;) {
      const { done, value } = await reader.read()
      if (done) {
        finished = true
        return Buffer.concat(chunks, size)
      }
      size += value.length
      if (size > limit) throw new Error('Response exceeds the size limit.')
      chunks.push(value)
    }
  } finally {
    if (!finished) await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}

export function createTelegramClient(token: string, fetcher: typeof fetch = fetch) {
  if (!/^\d+:[a-z0-9_-]+$/i.test(token)) throw new Error('Invalid Telegram bot token.')

  async function request<T>(
    operation: ApiOperation,
    input: object,
    schema: z.ZodType<T>,
    signal?: AbortSignal,
  ) {
    let response: Response
    try {
      response = await fetcher(`${origin}/bot${token}/${operation}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input),
        redirect: 'error',
        signal: deadline(signal),
      })
    } catch {
      // Fetch errors can reveal the credential-bearing URL.
      throw new TelegramApiError(operation)
    }
    const body: unknown = await readBody(response, metadataLimit)
      .then((bytes) => JSON.parse(bytes.toString('utf8')))
      .catch(() => undefined)

    let statusCode: number | undefined
    if (!response.ok) statusCode = response.status
    const payload = envelope.safeParse(body)
    if (!payload.success) throw new TelegramApiError(operation, statusCode)
    if (!payload.data.ok) {
      throw new TelegramApiError(
        operation,
        payload.data.error_code ?? statusCode,
        payload.data.parameters?.retry_after,
      )
    }
    if (statusCode !== undefined) throw new TelegramApiError(operation, statusCode)
    const result = schema.safeParse(payload.data.result)
    if (!result.success) throw new TelegramApiError(operation)
    return result.data
  }

  return {
    getMe(signal?: AbortSignal) {
      return request('getMe', {}, bot, signal)
    },

    getUpdates(offset: number | undefined, signal: AbortSignal) {
      return request(
        'getUpdates',
        { offset, timeout: 10, allowed_updates: allowedUpdates },
        updates,
        signal,
      )
    },

    webhookInfo() {
      return request(
        'getWebhookInfo',
        {},
        z.object({
          url: z.string(),
          pending_update_count: z.int(),
          last_error_date: z.int().optional(),
        }),
      )
    },

    setWebhook(url: string, secret: string) {
      return request(
        'setWebhook',
        {
          url,
          secret_token: secret,
          allowed_updates: allowedUpdates,
          max_connections: 8,
          drop_pending_updates: false,
        },
        z.literal(true),
      )
    },

    deleteWebhook() {
      return request('deleteWebhook', { drop_pending_updates: false }, z.literal(true))
    },

    sendMessage(chatId: number, text: string, signal: AbortSignal, buttons?: TelegramButtons) {
      const reply_markup = buttons && { inline_keyboard: buttons }
      return request('sendMessage', { chat_id: chatId, text, reply_markup }, sentMessage, signal)
    },

    editMessageText(
      chatId: number,
      messageId: number,
      text: string,
      signal: AbortSignal,
      buttons: TelegramButtons,
    ) {
      return request(
        'editMessageText',
        {
          chat_id: chatId,
          message_id: messageId,
          text,
          reply_markup: { inline_keyboard: buttons },
        },
        sentMessage,
        signal,
      )
    },

    choosingSticker(chatId: number, signal: AbortSignal) {
      return request(
        'sendChatAction',
        { chat_id: chatId, action: 'choose_sticker' },
        z.literal(true),
        signal,
      )
    },

    sendSticker(chatId: number, fileId: string, signal: AbortSignal, buttons?: TelegramButtons) {
      const reply_markup = buttons && { inline_keyboard: buttons }
      return request(
        'sendSticker',
        { chat_id: chatId, sticker: fileId, reply_markup },
        sentMessage,
        signal,
      )
    },

    requestReply(chatId: number, text: string, placeholder: string, signal: AbortSignal) {
      return request(
        'sendMessage',
        {
          chat_id: chatId,
          text,
          reply_markup: { force_reply: true, input_field_placeholder: placeholder },
        },
        sentMessage,
        signal,
      )
    },

    answerCallbackQuery(id: string, signal: AbortSignal) {
      return request('answerCallbackQuery', { callback_query_id: id }, z.literal(true), signal)
    },

    answerInlineQuery(id: string, answer: TelegramInlineAnswer, signal: AbortSignal) {
      return request(
        'answerInlineQuery',
        {
          inline_query_id: id,
          is_personal: true,
          cache_time: 0,
          ...answer,
        },
        z.literal(true),
        signal,
      )
    },

    enableInlineSearch(signal: AbortSignal) {
      return request(
        'setMySettings',
        {
          supports_inline_queries: true,
          inline_query_placeholder: 'Search your sticker collections',
        },
        z.literal(true),
        signal,
      )
    },

    getStickerSet(name: string, signal?: AbortSignal): Promise<TelegramStickerSet> {
      return request('getStickerSet', { name }, stickerSet, signal)
    },

    async downloadSticker(fileId: string, signal?: AbortSignal): Promise<Buffer> {
      const { file_path, file_size } = await request('getFile', { file_id: fileId }, file, signal)
      if (!safeFilePath(file_path) || (file_size ?? 0) > stickerLimit) {
        throw new TelegramApiError('downloadSticker')
      }
      let response: Response
      try {
        response = await fetcher(`${origin}/file/bot${token}/${file_path}`, {
          redirect: 'error',
          signal: deadline(signal),
        })
      } catch {
        throw new TelegramApiError('downloadSticker')
      }
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined)
        throw new TelegramApiError('downloadSticker', response.status)
      }
      try {
        const bytes = await readBody(response, stickerLimit)
        if (bytes.length === 0) throw new Error('Sticker is empty.')
        return bytes
      } catch {
        throw new TelegramApiError('downloadSticker')
      }
    },
  }
}
