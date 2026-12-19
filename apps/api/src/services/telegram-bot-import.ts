import type {
  createTelegramClient,
  TelegramButtons,
  TelegramUpdate,
} from '../platform/telegram/client.js'
import type { AdminGrant, createTelegramImportService } from './telegram-imports.js'

type Client = Pick<ReturnType<typeof createTelegramClient>, 'sendMessage' | 'answerCallbackQuery'>
type Collection = { id: string; name: string }
type Options = {
  ownerIds: ReadonlySet<string>
  adminGrant: (userId: string) => Promise<string | undefined>
  username: string
  listCollections: () => Promise<Collection[]>
  importIntoCollection: ReturnType<typeof createTelegramImportService>['importIntoCollection']
}
type Sender = { chatId: number; grant?: AdminGrant }
type State = { sender: Sender } & (
  | { stage: 'picking'; messageId: number; collections: Collection[] }
  | { stage: 'waiting'; messageId: number; collection: Collection }
  | { stage: 'selected'; collection: Collection }
)

const choose = 'import:choose'
const pick = (collection: Collection) => `import:${collection.id}`
const errors = {
  'invalid-link': 'This sticker has an invalid set name.',
  'not-found': 'The sticker set or collection could not be found.',
  conflict: 'This sticker set cannot be imported.',
  upstream: 'Telegram could not provide the sticker set.',
}

export function createTelegramBotImport(client: Client, options: Options, signal: AbortSignal) {
  const states = new Map<number, State>()
  const username = options.username.toLowerCase()

  async function authorize(chatId: number, pending?: State): Promise<Sender | undefined> {
    const userId = String(chatId)
    if (options.ownerIds.has(userId)) return { chatId }

    const grantId = await options.adminGrant(userId).catch(() => null)
    if (grantId && (!pending || pending.sender.grant?.grantId === grantId)) {
      return { chatId, grant: { userId, grantId } }
    }
    states.delete(chatId)
    let reason = 'Only an administrator can import sticker sets.'
    if (grantId === null) reason = 'Could not verify your access. Send /import to try again.'
    else if (grantId) reason = 'Your access changed. Send /import to start again.'
    await client.sendMessage(chatId, reason, signal)
  }

  async function beginImport(sender: Sender, preferredId?: string) {
    const { chatId } = sender
    states.delete(chatId)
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
    states.set(chatId, { sender, stage: 'picking', messageId: message_id, collections })
  }

  async function prepare(sender: Sender, collection: Collection, canChoose: boolean) {
    const { chatId } = sender
    states.set(chatId, { sender, stage: 'selected', collection })
    let buttons: TelegramButtons | undefined
    if (canChoose) buttons = [[{ text: 'Choose another collection', callback_data: choose }]]
    const { message_id } = await client.sendMessage(
      chatId,
      `Send one sticker now to import its entire set into ${collection.name}. Use /cancel to stop.`,
      signal,
      buttons,
    )
    states.set(chatId, { sender, stage: 'waiting', messageId: message_id, collection })
  }

  async function importSticker(sender: Sender, collection: Collection, setName?: string) {
    const { chatId, grant } = sender
    states.set(chatId, { sender, stage: 'selected', collection })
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
    if (!grant)
      receipt += ` Analysis jobs queued: ${queued}. Open the dashboard to analyze this set.`
    await client.sendMessage(chatId, receipt, signal)
    console.log('Replied to a Telegram sticker set import.')
  }

  async function handleButton(callback: NonNullable<TelegramUpdate['callback_query']>) {
    if (!callback.data?.startsWith('import:')) return
    await client.answerCallbackQuery(callback.id, signal)
    const message = callback.message
    if (message?.chat.type !== 'private' || message.chat.id !== callback.from.id) return
    const state = states.get(message.chat.id)
    if (!state || state.stage === 'selected' || state.messageId !== message.message_id) return
    const sender = await authorize(message.chat.id, state)
    if (!sender) return
    if (state.stage === 'waiting' && callback.data === choose) {
      await beginImport(sender)
    } else if (state.stage === 'picking') {
      const selected = state.collections.find((collection) => pick(collection) === callback.data)
      if (selected) await prepare(sender, selected, true)
    }
  }

  return async function handleImport({ message, callback_query }: TelegramUpdate) {
    if (callback_query) return handleButton(callback_query)
    if (message?.chat.type !== 'private' || message.chat.id !== message.from?.id) return
    const chatId = message.chat.id
    const state = states.get(chatId)
    const command = message.text?.trim().split(/\s+/, 1)[0].toLowerCase()
    if (command === '/import' || command === `/import@${username}`) {
      const sender = await authorize(chatId)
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
    if (!state || state.stage === 'selected') return
    const cancel = command === '/cancel' || command === `/cancel@${username}`
    if (!cancel && !(state.stage === 'waiting' && message.sticker)) return
    const sender = await authorize(chatId, state)
    if (!sender) return
    if (cancel) {
      if (state.stage === 'picking') states.delete(chatId)
      else states.set(chatId, { sender, stage: 'selected', collection: state.collection })
      await client.sendMessage(chatId, 'Import cancelled.', signal)
    } else if (state.stage === 'waiting') {
      await importSticker(sender, state.collection, message.sticker?.set_name)
    }
  }
}
