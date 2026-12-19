import { setTimeout } from 'node:timers/promises'
import { collectionStart, subscriptionParameter } from '../catalog/telegram-collection-links.js'
import { normalize, parseQuery } from '../catalog/telegram-query.js'
import type {
  createTelegramClient,
  TelegramInlineAnswer,
  TelegramUpdate,
} from '../platform/telegram/client.js'
import type { createTelegramSearchRepository } from '../repositories/telegram-search-store.js'
import type { createSubscriptionRepository } from '../repositories/subscription-store.js'

type Client = Pick<ReturnType<typeof createTelegramClient>, 'answerInlineQuery'>
type SearchRepository = Pick<
  ReturnType<typeof createTelegramSearchRepository>,
  'browse' | 'search'
> &
  Pick<ReturnType<typeof createSubscriptionRepository>, 'listCollections'>
type InlineQuery = NonNullable<TelegramUpdate['inline_query']>
type IsCurrent = () => Promise<boolean>
type PrivateHandoff = () => Promise<TelegramInlineAnswer>

const pageSize = 8
const settleMs = 450

function prompt(text: string, start_parameter: string): TelegramInlineAnswer {
  const characters = Array.from(text)
  if (characters.length > 48) text = `${characters.slice(0, 47).join('')}…`
  return { results: [], button: { text, start_parameter } }
}

function stickerPage(
  matches: { id: string; fileId: string }[],
  offset: number,
): TelegramInlineAnswer {
  const response: TelegramInlineAnswer = {
    results: matches
      .slice(0, pageSize)
      .map(({ id, fileId }) => ({ type: 'sticker', id, sticker_file_id: fileId })),
  }
  if (matches.length > pageSize) response.next_offset = String(offset + pageSize)
  return response
}

export function createTelegramInlineSearch(
  client: Client,
  repository: SearchRepository,
  signal: AbortSignal,
  continuePrivately?: (
    userId: number,
    query: string,
    collectionId?: string,
    mode?: 'offer' | 'keyword',
  ) => string | Promise<string>,
) {
  const pending = new Map<number, AbortController>()

  async function lookup(
    query: InlineQuery,
    offset: number,
    request: AbortSignal,
  ): Promise<TelegramInlineAnswer | PrivateHandoff> {
    const userId = query.from.id
    const collections = await repository.listCollections(userId)
    request.throwIfAborted()
    const { target, keyword } = parseQuery(query.query, collections)
    if (target && !target.subscribed) {
      const start = subscriptionParameter(target.id)
      const label = `Subscribe to ${normalize(target.name)}`
      if (!keyword || !continuePrivately) return prompt(label, start)
      return async () => {
        const key = await continuePrivately(userId, keyword, target.id, 'keyword')
        return prompt(label, start + '_' + key)
      }
    }
    if (target && !keyword) {
      const matches = await repository.browse(userId, target.id, offset, pageSize + 1)
      if (!matches.length && !offset)
        return prompt('No stickers here · Browse collections', collectionStart.browse)
      return stickerPage(matches, offset)
    }
    const scope = collections.filter((c) => c.subscribed && (!target || target.id === c.id))
    if (!scope.length) {
      if (keyword && continuePrivately)
        return async () =>
          prompt(
            'Choose a collection',
            await continuePrivately(userId, keyword, undefined, 'keyword'),
          )
      return prompt('Browse Collections', collectionStart.browse)
    }
    if (!keyword) {
      let names = scope
        .slice(0, 3)
        .map((c) => normalize(c.name))
        .join(', ')
      if (scope.length > 3) names += ` +${scope.length - 3}`
      return prompt(`Try “sleepy” in ${names}`, collectionStart.search)
    }

    const matches = await repository.search(
      userId,
      scope.map((c) => c.id),
      keyword,
      offset,
      pageSize + 1,
      target?.name,
    )
    request.throwIfAborted()
    if (!matches.length && !offset) {
      if (!continuePrivately) return prompt('No matches. Search tips', collectionStart.help)
      return async () =>
        prompt(
          'No matches · Try AI in private',
          await continuePrivately(userId, keyword, target?.id),
        )
    }
    return stickerPage(matches, offset)
  }

  async function respond(query: InlineQuery, request: AbortSignal, isCurrent?: IsCurrent) {
    async function current() {
      request.throwIfAborted()
      if (isCurrent) return isCurrent()
      return true
    }

    function unavailable() {
      request.throwIfAborted()
      console.warn('Could not query Telegram sticker subscriptions or results.')
      return prompt('Search unavailable. Help', collectionStart.help)
    }

    let offset = 0
    if (/^[1-9]\d{0,5}$/.test(query.offset)) offset = Number(query.offset)
    if (query.query.trim() && !offset) await setTimeout(settleMs, undefined, { signal: request })
    if (!(await current())) return
    let response = await lookup(query, offset, request).catch(unavailable)
    if (!(await current())) return
    if (typeof response === 'function') {
      // Only save a private continuation for the latest query.
      response = await response().catch(unavailable)
      if (!(await current())) return
    }
    await client.answerInlineQuery(query.id, response, request)
    console.log(`Answered a Telegram inline query with ${response.results.length} stickers.`)
  }

  function receive(query: InlineQuery) {
    const userId = query.from.id
    pending.get(userId)?.abort()
    const controller = new AbortController()
    pending.set(userId, controller)
    const request = AbortSignal.any([signal, controller.signal])
    void respond(query, request)
      .catch(() => {
        if (!request.aborted) console.warn('Telegram could not confirm the inline reply.')
      })
      .finally(() => {
        if (pending.get(userId) === controller) pending.delete(userId)
      })
  }

  // Separate function invocations cannot share local abort controllers.
  function receiveWebhook(query: InlineQuery, isCurrent: IsCurrent) {
    return respond(query, signal, isCurrent)
  }

  return { receive, receiveWebhook }
}
