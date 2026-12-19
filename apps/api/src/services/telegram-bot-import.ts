import type { ImportState } from '../contracts/telegram-state.js'
import type {
  createTelegramClient,
  TelegramButtons,
  TelegramUpdate,
} from '../platform/telegram/client.js'
import type { createTelegramBotState } from '../repositories/telegram-bot-state.js'
import type { createTelegramImportService } from './telegram-imports.js'

type Client = Pick<ReturnType<typeof createTelegramClient>, 'sendMessage' | 'answerCallbackQuery'>
type Collection = { id: string; name: string }
type Options = {
  ownerIds: ReadonlySet<string>
  adminGrant: (userId: string) => Promise<string | undefined>
  username: string
  listCollections: () => Promise<Collection[]>
  importIntoCollection: ReturnType<typeof createTelegramImportService>['importIntoCollection']
  imports?: ReturnType<typeof createTelegramBotState>['imports']
}
type Sender = ImportState['sender']

function localImports() {
  const states = new Map<number, ImportState>()
  return {
    save(state: ImportState) {
      states.set(state.sender.chatId, state)
    },
    find(chatId: number) {
      const state = states.get(chatId)
      if (!state) return
      return { state, claim: () => states.get(chatId) === state && states.delete(chatId) }
    },
  }
}

const choose = 'import:choose'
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

  async function beginImport(sender: Sender, preferredId?: string) {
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
      let prompt = 'Create a collection in the dashboard first.'
      if (sender.grant) prompt = 'Ask an owner to create a collection first.'
      await client.sendMessage(chatId, prompt, signal)
      return
    }
    if (collections.length === 1) {
      await prepare(sender, collections[0], false)
      return
    }
    const preferred = collections.find(({ id }) => id === preferredId)
    if (preferred) {
      await prepare(sender, preferred, true)
      return
    }
    const buttons = collections.map((collection) => [
      { text: collection.name, callback_data: pick(collection) },
    ])
    const { message_id } = await client.sendMessage(
      chatId,
      'Choose a collection, then send one sticker to import its entire set.',
      signal,
      buttons,
    )
    await states.save({ sender, stage: 'picking', messageId: message_id, collections })
  }

  async function prepare(sender: Sender, collection: Collection, canChoose: boolean) {
    const { chatId } = sender
    let buttons: TelegramButtons | undefined
    if (canChoose) buttons = [[{ text: 'Choose another collection', callback_data: choose }]]
    const { message_id } = await client.sendMessage(
      chatId,
      `Send one sticker now to import its entire set into ${collection.name}. Use /cancel to stop.`,
      signal,
      buttons,
    )
    await states.save({ sender, stage: 'waiting', messageId: message_id, collection })
  }

  async function importSticker(sender: Sender, collection: Collection, setName?: string) {
    const { chatId, grant } = sender
    await states.save({ sender, stage: 'selected', collection })
    if (!setName) {
      await client.sendMessage(
        chatId,
        'This sticker does not belong to a set. Send /import to try again.',
        signal,
      )
      return
    }

    await client.sendMessage(chatId, `Importing the sticker set into ${collection.name}…`, signal)
    const result = await options
      .importIntoCollection(setName, collection.id, signal, grant)
      .catch(() => {
        console.error('Could not save the Telegram sticker set.')
        return undefined
      })
    if (!result?.ok) {
      let reason = 'Could not save the sticker set.'
      if (result) reason = errors[result.reason]
      await client.sendMessage(chatId, `${reason} Send /import to try again.`, signal)
      return
    }
    const { name, stickerIds, queued } = result.value
    let receipt = `Added ${name} to ${collection.name}. Stickers: ${stickerIds.length}.`
    if (!grant) {
      let dashboard = 'the dashboard'
      if (options.imports) dashboard = 'the local dashboard'
      receipt += ` Analysis jobs queued: ${queued}. Open ${dashboard} to analyze this set.`
    }
    await client.sendMessage(chatId, receipt, signal)
    console.log('Replied to a Telegram sticker set import.')
  }

  async function handleButton(
    callback: NonNullable<TelegramUpdate['callback_query']>,
    updateId: number,
  ) {
    if (!callback.data?.startsWith('import:')) return
    await client.answerCallbackQuery(callback.id, signal)
    const message = callback.message
    if (message?.chat.type !== 'private' || message.chat.id !== callback.from.id) return
    const prompt = await states.find(message.chat.id)
    if (!prompt) return
    const { state } = prompt
    if (options.imports && updateId <= state.sender.updateId) return
    if (state.stage === 'selected' || state.messageId !== message.message_id) return
    let selected
    if (state.stage === 'picking') {
      selected = state.collections.find((collection) => pick(collection) === callback.data)
      if (!selected) return
    } else if (callback.data !== choose) return
    if (!(await prompt.claim())) return
    const sender = await authorize(message.chat.id, updateId, state)
    if (!sender) return
    if (selected) return prepare(sender, selected, true)
    return beginImport(sender)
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
    if (options.imports && state && updateId <= state.sender.updateId) return
    if (start) {
      if (prompt && !(await prompt.claim())) return
      const sender = await authorize(chatId, updateId)
      if (!sender) return
      let preferredId: string | undefined
      if (
        state &&
        state.stage !== 'picking' &&
        state.sender.grant?.grantId === sender.grant?.grantId
      )
        preferredId = state.collection.id
      return beginImport(sender, preferredId)
    }
    if (!prompt || !state || state.stage === 'selected') return
    if (!cancel && !(state.stage === 'waiting' && message.sticker)) return
    if (!(await prompt.claim())) return
    const sender = await authorize(chatId, updateId, state)
    if (!sender) return
    if (cancel) {
      if (state.stage === 'waiting')
        await states.save({ sender, stage: 'selected', collection: state.collection })
      await client.sendMessage(chatId, 'Import cancelled.', signal)
    } else if (state.stage === 'waiting') {
      await importSticker(sender, state.collection, message.sticker?.set_name)
    }
  }
}
