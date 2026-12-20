import { setTimeout as delay } from 'node:timers/promises'
import { continuationSeconds, type ImportState } from '../contracts/telegram-state.js'
import {
  TelegramApiError,
  type createTelegramClient,
  type TelegramButtons,
  type TelegramUpdate,
} from '../platform/telegram/client.js'
import type { createTelegramBotState } from '../repositories/telegram-bot-state.js'
import type { createTelegramImportService } from './telegram-imports.js'

type Client = Pick<
  ReturnType<typeof createTelegramClient>,
  'sendMessage' | 'editMessageText' | 'answerCallbackQuery'
>
type Collection = { id: string; name: string }
type Options = {
  ownerIds: ReadonlySet<string>
  adminGrant: (userId: string) => Promise<string | undefined>
  dashboardOrigin?: string
  username: string
  listCollections: () => Promise<Collection[]>
  importIntoCollection: ReturnType<typeof createTelegramImportService>['importIntoCollection']
  imports?: ReturnType<typeof createTelegramBotState>['imports']
}
type Sender = ImportState['sender']

function localImports() {
  const states = new Map<number, { state: ImportState; expires: number }>()
  return {
    save(state: ImportState) {
      states.set(state.sender.chatId, { state, expires: Date.now() + continuationSeconds * 1000 })
    },
    find(chatId: number) {
      const entry = states.get(chatId)
      if (!entry) return
      if (entry.expires <= Date.now()) {
        states.delete(chatId)
        return
      }
      return {
        state: entry.state,
        claim: () => states.get(chatId) === entry && states.delete(chatId),
      }
    },
  }
}

const choose = 'import:choose'
const done = 'import:done'
const controls: TelegramButtons = [
  [
    { text: 'Change collection', callback_data: choose },
    { text: 'Done', callback_data: done },
  ],
]
const pick = (collection: Collection) => `import:${collection.id}`
const errors = {
  'invalid-link': 'This sticker has an invalid set name.',
  'not-found': 'The sticker set or collection could not be found.',
  conflict: 'This sticker set cannot be imported.',
  upstream: 'Telegram could not provide the sticker set.',
}

export function createTelegramBotImport(client: Client, options: Options, signal: AbortSignal) {
  const states = options.imports ?? localImports()
  const username = options.username.toLowerCase()

  async function authorize(
    chatId: number,
    updateId: number,
    pending?: ImportState,
  ): Promise<Sender | undefined> {
    const userId = String(chatId)
    if (options.ownerIds.has(userId)) return { chatId, updateId }

    const grantId = await options.adminGrant(userId).catch(() => null)
    if (grantId && (!pending || pending.sender.grant?.grantId === grantId)) {
      return { chatId, updateId, grant: { userId, grantId } }
    }
    let reason = 'Only an administrator can import sticker sets.'
    if (grantId === null) reason = 'Could not verify your access. Send /import to try again.'
    else if (grantId) reason = 'Your access changed. Send /import to start again.'
    await client.sendMessage(chatId, reason, signal)
  }

  async function loadCollections(sender: Sender) {
    const { chatId } = sender
    const collections = await options.listCollections().catch(() => undefined)
    if (!collections) {
      await client.sendMessage(
        chatId,
        'Could not load collections. Send /import to try again.',
        signal,
      )
      return
    }
    if (!collections.length) {
      if (options.dashboardOrigin) {
        const url = new URL('/#/collections', options.dashboardOrigin).href
        await client.sendMessage(
          chatId,
          'Create a collection in the dashboard, then send /import again.',
          signal,
          [[{ text: 'Open Collections', url }]],
        )
      } else {
        let prompt = 'Create a collection in the dashboard first.'
        if (sender.grant) prompt = 'Ask an owner to create a collection first.'
        await client.sendMessage(chatId, prompt, signal)
      }
      return
    }
    return collections
  }

  async function showPicker(sender: Sender, collections: Collection[], missing = false) {
    let text = `Choose a collection (${collections.length})`
    const names = collections.map(({ name }) => name).join(' · ')
    if (names.length <= 3800) text += '\n' + names
    if (missing) text = 'That collection is no longer available.\n' + text
    const buttons = collections.map((collection) => ({
      text: collection.name,
      callback_data: pick(collection),
    }))
    const rows: TelegramButtons = []
    for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2))
    const { message_id } = await client.sendMessage(sender.chatId, text, signal, rows)
    await states.save({ sender, stage: 'picking', messageId: message_id, collections })
  }

  async function beginImport(sender: Sender, selectedId?: string) {
    const collections = await loadCollections(sender)
    if (!collections) return
    if (!selectedId && collections.length > 1) return showPicker(sender, collections)
    const collection = collections.find(({ id }) => !selectedId || id === selectedId)
    if (!collection) return showPicker(sender, collections, true)
    const { message_id } = await client.sendMessage(
      sender.chatId,
      `Importing into ${collection.name}. Send one sticker per set. Each adds the entire set.\n` +
        'Tap Done or send /cancel to stop. Import closes after 10 minutes of inactivity.',
      signal,
      controls,
    )
    await states.save({ sender, stage: 'batch', messageId: message_id, collection })
  }

  async function replyToSticker(chatId: number, text: string, progressId?: number) {
    const receipt = text + '\nSend another sticker or tap Done.'
    async function send() {
      if (progressId !== undefined) {
        try {
          return await client.editMessageText(chatId, progressId, receipt, signal, controls)
        } catch (error) {
          if (signal.aborted || (error instanceof TelegramApiError && error.statusCode === 429))
            throw error
          // The user may have deleted the progress message during the download.
        }
      }
      return client.sendMessage(chatId, receipt, signal, controls)
    }
    try {
      await send()
    } catch (error) {
      // Retry only an explicitly throttled reply. The set may already be saved.
      if (!(error instanceof TelegramApiError) || error.statusCode !== 429) throw error
      if (!error.retryAfterSeconds || error.retryAfterSeconds > 10) throw error
      await delay(error.retryAfterSeconds * 1000, undefined, { signal })
      await send()
    }
  }

  async function importSticker(
    sender: Sender,
    batch: Extract<ImportState, { stage: 'batch' }>,
    setName?: string,
  ) {
    const { chatId, grant } = sender
    const collections = await loadCollections(sender)
    if (!collections) return
    const collection = collections.find(({ id }) => id === batch.collection.id)
    if (!collection) return showPicker(sender, collections, true)

    // Renew the timeout without moving the selection boundary. Telegram can deliver
    // two stickers in reverse order. The webhook already deduplicates update IDs.
    await states.save({ ...batch, collection })
    if (!setName) {
      return replyToSticker(chatId, 'This sticker does not belong to a set.')
    }

    // Start the import immediately. Only slow imports need a message to update.
    let progress: Promise<number | undefined> | undefined
    const timer = setTimeout(() => {
      if (signal.aborted) return
      const deadline = AbortSignal.any([signal, AbortSignal.timeout(2500)])
      progress = client
        .sendMessage(chatId, `Importing ${setName} into ${collection.name}…`, deadline)
        .then((message) => message.message_id)
        .catch(() => undefined)
    }, 1000)
    const result = await options
      .importIntoCollection(setName, collection.id, signal, grant)
      .catch(() => {
        console.error('Could not save the Telegram sticker set.')
        return undefined
      })
      .finally(() => clearTimeout(timer))
    const progressId = await progress
    if (!result?.ok) {
      let reason = 'Could not save the sticker set.'
      if (result) reason = errors[result.reason]
      return replyToSticker(chatId, reason, progressId)
    }
    const { name, stickerIds } = result.value
    const receipt = `Added ${name} to ${collection.name}. Stickers: ${stickerIds.length}.`
    await replyToSticker(chatId, receipt, progressId)
    console.log('Replied to a Telegram sticker set import.')
  }

  async function handleButton(
    callback: NonNullable<TelegramUpdate['callback_query']>,
    updateId: number,
  ) {
    if (!callback.data?.startsWith('import:')) return
    // A slow import can outlive Telegram's callback acknowledgement window.
    await client.answerCallbackQuery(callback.id, signal).catch(() => undefined)
    const message = callback.message
    if (message?.chat.type !== 'private' || message.chat.id !== callback.from.id) return
    const prompt = await states.find(message.chat.id)
    if (!prompt) return
    const { state } = prompt
    if (updateId <= state.sender.updateId) return
    let selectedId: string | undefined
    if (state.stage === 'picking') {
      if (state.messageId !== message.message_id) return
      selectedId = state.collections.find((collection) => pick(collection) === callback.data)?.id
      if (!selectedId) return
    } else {
      // Accept controls on any receipt since this batch opened.
      if (state.stage !== 'batch' || message.message_id < state.messageId) return
      if (callback.data !== choose && callback.data !== done) return
    }
    if (!(await prompt.claim())) return
    const sender = await authorize(message.chat.id, updateId, state)
    if (!sender) return
    if (callback.data === done) {
      await client.sendMessage(
        sender.chatId,
        'Import finished. Send /import to start again.',
        signal,
      )
      return
    }
    return beginImport(sender, selectedId)
  }

  return async function handleImport({
    update_id: updateId,
    message,
    callback_query,
  }: TelegramUpdate) {
    if (callback_query) return handleButton(callback_query, updateId)
    if (message?.chat.type !== 'private' || message.chat.id !== message.from?.id) return
    const chatId = message.chat.id
    const command = message.text?.trim().split(/\s+/, 1)[0].toLowerCase()
    const start = command === '/import' || command === `/import@${username}`
    const cancel = command === '/cancel' || command === `/cancel@${username}`
    if (!start && !cancel && !message.sticker) return
    const prompt = await states.find(chatId)
    const state = prompt?.state
    // A delayed webhook delivery can predate the current prompt, even within the same chat.
    if (state && updateId <= state.sender.updateId) return
    if (start) {
      if (prompt && !(await prompt.claim())) return
      const sender = await authorize(chatId, updateId)
      if (sender) await beginImport(sender)
      return
    }
    if (!prompt || !state || (!cancel && state.stage !== 'batch')) return
    if (!(await prompt.claim())) return
    const sender = await authorize(chatId, updateId, state)
    if (!sender) return
    if (cancel) {
      await client.sendMessage(chatId, 'Import cancelled.', signal)
    } else if (state.stage === 'batch') {
      await importSticker(sender, state, message.sticker?.set_name)
    }
  }
}
