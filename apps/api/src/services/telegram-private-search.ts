import { randomBytes } from 'node:crypto'
import { collectionStart } from '../catalog/telegram-collection-links.js'
import { normalize, parseQuery } from '../catalog/telegram-query.js'
import type { SearchConstraints } from '../contracts/inference.js'
import type { SearchInput } from '../contracts/telegram-state.js'
import type {
  createTelegramClient,
  TelegramButtons,
  TelegramUpdate,
} from '../platform/telegram/client.js'
import type { createSubscriptionRepository } from '../repositories/subscription-store.js'
import type { createTelegramBotState } from '../repositories/telegram-bot-state.js'
import type { createTelegramSearchRepository } from '../repositories/telegram-search-store.js'
import type { createSearchService } from './discovery.js'
import { browseButton, collectionChoices } from './telegram-collections.js'
import { createSearchMemory } from './telegram-search-memory.js'

type Client = Pick<
  ReturnType<typeof createTelegramClient>,
  'sendMessage' | 'sendSticker' | 'choosingSticker' | 'requestReply' | 'answerCallbackQuery'
>
type Options = ReturnType<typeof createTelegramSearchRepository> &
  Pick<ReturnType<typeof createSubscriptionRepository>, 'listCollections'> & {
    username: string
    memory?: ReturnType<typeof createTelegramBotState>['memory']
    agentFor(userId: number): ReturnType<typeof createSearchService>['privateTurn']
  }
type Collection = Awaited<ReturnType<Options['listCollections']>>[number]
type Destination = { userId: number; chatId: number; updateId?: number }

const fresh: SearchConstraints = { subject: '', motion: 'any' }
const resultLimit = 3
const noMatches = 'No matches. Try a different keyword.'
const expired = 'That search expired. Send a keyword to search again.'
const refine = 'search:refine'
const askPrefix = 'search:ask:'

export function createTelegramPrivateSearch(client: Client, options: Options, signal: AbortSignal) {
  const memory = options.memory ?? createSearchMemory()
  const pending = new Map<number, { controller: AbortController; done: Promise<void> }>()

  function clear(userId: number) {
    pending.get(userId)?.controller.abort()
    pending.delete(userId)
    return memory.clear(userId)
  }

  async function continuePrivately(
    userId: number,
    query: string,
    collectionId?: string,
    mode: 'keyword' | 'offer' = 'offer',
  ) {
    const key = collectionStart.retryPrefix + randomBytes(12).toString('base64url')
    await memory.remember(userId, key, { mode, query, collectionId })
    return key
  }

  async function inlineKeyword(userId: number, key: string, collectionId: string) {
    if (!key.startsWith(collectionStart.retryPrefix)) return
    const saved = await memory.take(userId, key)
    if (saved?.mode === 'keyword' && saved.collectionId === collectionId) return saved.query
  }

  // Subscribing can resume a free lookup, but must never spend an AI turn.
  async function resume(userId: number, messageId: number, collectionId: string, chatId: number) {
    const saved = await memory.take(userId, 'subscribe:' + messageId)
    if (!saved || (saved.collectionId && saved.collectionId !== collectionId)) return
    return enqueue({ userId, chatId }, { ...saved, collectionId })
  }

  async function search(
    { userId, chatId, updateId }: Destination,
    input: SearchInput,
    request: AbortSignal,
  ) {
    request.throwIfAborted()
    if (input.query.length > 512) {
      await client.sendMessage(chatId, 'Keep your search to 512 characters or fewer.', request)
      return
    }
    const directory = await options.listCollections(userId)
    request.throwIfAborted()
    let query = input.query
    let target: Collection | undefined
    if (input.collectionId) {
      target = directory.find((c) => c.id === input.collectionId)
      if (!target) {
        await client.sendMessage(chatId, 'That collection is unavailable.', request, [
          [browseButton],
        ])
        return
      }
    } else {
      const parsed = parseQuery(query, directory)
      target = parsed.target
      query = parsed.keyword
    }
    const collectionId = target?.id
    const collections = directory
      .filter((c) => c.subscribed && (!target || c.id === collectionId))
      .map((c) => c.id)
    const clues = input.clues ?? fresh

    async function subscribe(choices: Collection[], text: string) {
      const sent = await client.sendMessage(chatId, text, request, collectionChoices(choices))
      request.throwIfAborted()
      let mode: SearchInput['mode'] = 'offer'
      if (input.mode === 'keyword') mode = 'keyword'
      await memory.remember(userId, 'subscribe:' + sent.message_id, {
        mode,
        query,
        collectionId,
        clues: input.clues,
      })
    }

    if (!collections.length) {
      if (target) return subscribe([target], `Subscribe to search ${target.name}.`)
      if (!directory.length) {
        await client.sendMessage(chatId, 'No collections yet. Check back soon.', request, [
          [browseButton],
        ])
        return
      }
      return subscribe(directory, 'Choose a collection to search.')
    }

    function rememberReply(messageId: number, constraints: SearchConstraints) {
      request.throwIfAborted()
      return memory.remember(userId, 'reply:' + messageId, {
        mode: 'ask',
        query: '',
        collectionId,
        clues: constraints,
      })
    }

    async function prompt(text: string, constraints: SearchConstraints) {
      const sent = await client.requestReply(chatId, text, 'Describe the sticker', request)
      await rememberReply(sent.message_id, constraints)
    }

    if (!query) {
      if (target && input.mode === 'keyword') {
        const sent = await client.requestReply(
          chatId,
          `What should I find in ${target.name}?`,
          'Keyword',
          request,
        )
        request.throwIfAborted()
        await memory.remember(userId, 'reply:' + sent.message_id, {
          mode: 'keyword',
          query: '',
          collectionId,
        })
        return
      }
      let question = 'Describe a sticker, like “a sleepy penguin”.'
      if (target) question = `Describe a sticker in ${target.name}.`
      if (input.clues) question = 'What would you like to change?'
      return prompt(question + ' OpenAI uses your clues and matching sticker details.', clues)
    }

    async function askButton(): Promise<TelegramButtons> {
      const key = askPrefix + randomBytes(12).toString('base64url')
      await memory.remember(userId, key, { mode: 'ask', query, collectionId, clues })
      return [[{ text: 'Ask OpenAI', callback_data: key }]]
    }

    if (input.mode === 'offer') {
      let scope = 'your subscriptions'
      if (target) scope = target.name
      await client.sendMessage(
        chatId,
        `Search ${scope} for “${query}” with OpenAI?`,
        request,
        await askButton(),
      )
      return
    }

    async function deliver(
      ids: string[],
      constraints?: SearchConstraints,
      buttons?: TelegramButtons,
    ) {
      let sent = 0
      let attached = false
      for (const [index, id] of ids.entries()) {
        request.throwIfAborted()
        const fileId = await options.deliveryFile(userId, collections, id)
        if (!fileId) continue
        let actions
        if (index === ids.length - 1 || sent === resultLimit - 1) actions = buttons
        const sticker = await client.sendSticker(chatId, fileId, request, actions)
        request.throwIfAborted()
        if (actions) attached = true
        if (constraints) await rememberReply(sticker.message_id, constraints)
        if (++sent === resultLimit) break
      }
      // Access to a later sticker can disappear while earlier results are in flight.
      if (sent && buttons && !attached) {
        const message = await client.sendMessage(chatId, 'Keep searching?', request, buttons)
        if (constraints) await rememberReply(message.message_id, constraints)
      }
      return sent
    }

    async function keywords(notice?: string) {
      const matches = await options.search(userId, collections, query, 0, resultLimit, target?.name)
      request.throwIfAborted()
      let buttons
      if (!notice) buttons = await askButton()
      const sent = await deliver(
        matches.map(({ id }) => id),
        undefined,
        buttons,
      )
      if (!sent && notice) notice += ' ' + noMatches
      else if (!sent) notice = 'No keyword matches. Try AI with the same search?'
      if (notice) await client.sendMessage(chatId, notice, request, buttons)
    }

    if (input.mode === 'keyword' || updateId === undefined) return keywords()
    void client.choosingSticker(chatId, request).catch(() => undefined)
    const result = await options.agentFor(userId)(
      { collections, collectionName: target?.name, query, constraints: clues, signal: request },
      () => options.claimTurn(userId, updateId),
    )
    request.throwIfAborted()
    if (result.status === 'duplicate') return
    if (result.status === 'limit') {
      return keywords('Daily AI limit reached. Using keyword search until midnight UTC.')
    }
    if (result.status === 'ambiguous') {
      return prompt('Several characters share that name. Which one do you mean?', clues)
    }
    if (result.status === 'no-character') {
      if (target || result.characterIds.length !== 1) return prompt(noMatches, clues)
      const linked = await options.characterCollections(result.characterIds[0])
      const suggestions = directory.filter((c) => !c.subscribed && linked.includes(c.id))
      if (!suggestions.length) return prompt(noMatches, clues)
      request.throwIfAborted()
      return subscribe(
        suggestions,
        'This character is in another collection. Subscribe to continue.',
      )
    }
    if (result.status === 'empty') {
      await client.sendMessage(chatId, 'No searchable stickers here yet.', request, [
        [browseButton],
      ])
      return
    }
    const { panel, constraints } = result
    if (panel.status === 'error' || panel.status === 'fallback') {
      return keywords('AI search is unavailable. Using keywords. Try again later.')
    }
    if (panel.status === 'clarify' && panel.message) return prompt(panel.message, constraints)
    const ids = panel.results.map(({ id }) => id)
    const sent = await deliver(ids, constraints, [
      [{ text: 'Refine with AI', callback_data: refine }],
    ])
    if (!sent) return prompt('No matches yet. What other detail do you remember?', constraints)
  }

  // Keep turns in order for this sender while polling and inline search stay responsive.
  function enqueue(destination: Destination, input: SearchInput) {
    const { userId, chatId } = destination
    const previous = pending.get(userId)
    const controller = previous?.controller ?? new AbortController()
    const request = AbortSignal.any([signal, controller.signal])
    const done = Promise.resolve(previous?.done)
      .then(() => search(destination, input, request))
      .catch(async () => {
        if (!request.aborted) {
          await client
            .sendMessage(chatId, 'Search failed. Please try again.', request)
            .catch(() => undefined)
        }
      })
      .finally(() => {
        if (pending.get(userId)?.done === done) pending.delete(userId)
      })
    pending.set(userId, { controller, done })
    return done
  }

  async function receive({
    update_id: updateId,
    message,
    callback_query: callback,
  }: TelegramUpdate) {
    if (callback?.data?.startsWith('search:')) {
      await client.answerCallbackQuery(callback.id, signal)
      if (callback.message?.chat.type !== 'private') return
      const userId = callback.from.id
      const chatId = callback.message.chat.id
      const destination = { userId, chatId, updateId }
      if (callback.data === 'search:enable') return enqueue(destination, { mode: 'ask', query: '' })
      let saved
      if (callback.data === refine) saved = await memory.reply(userId, callback.message.message_id)
      else if (callback.data.startsWith(askPrefix)) saved = await memory.take(userId, callback.data)
      if (saved) return enqueue(destination, saved)
      await client.sendMessage(chatId, expired, signal)
      return
    }
    if (message?.chat.type !== 'private' || !message.from || !message.text) return
    const text = normalize(message.text)
    if (!text) return
    const userId = message.from.id
    const chatId = message.chat.id
    const destination = { userId, chatId, updateId }
    if (!text.startsWith('/')) {
      const replyId = message.reply_to_message?.message_id
      if (replyId !== undefined) {
        const saved = await memory.reply(userId, replyId)
        if (saved) return enqueue(destination, { ...saved, query: text })
      }
      return enqueue(destination, { mode: 'keyword', query: text })
    }

    const [token, ...words] = text.split(' ')
    const command = token.toLowerCase()
    const addressed = (name: string) =>
      command === name || command === name + '@' + options.username.toLowerCase()
    if (addressed('/off') || addressed('/new')) {
      await clear(userId)
      await client.sendMessage(chatId, 'Clues cleared. Send a keyword or use /ask.', signal)
      return
    }
    const query = words.join(' ')
    if (addressed('/start') && query.startsWith(collectionStart.retryPrefix)) {
      const saved = await memory.take(userId, query)
      if (saved) return enqueue(destination, saved)
      await client.sendMessage(chatId, expired, signal)
      return
    }
    if (addressed('/ask') || addressed('/ai')) return enqueue(destination, { mode: 'ask', query })
  }

  return { receive, clear, resume, continuePrivately, inlineKeyword }
}
