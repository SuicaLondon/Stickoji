import { z } from 'zod'
import { collectionStart } from '../catalog/telegram-collection-links.js'
import { normalize } from '../catalog/telegram-query.js'
import {
  TelegramApiError,
  type createTelegramClient,
  type TelegramButtons,
  type TelegramUpdate,
} from '../platform/telegram/client.js'
import type { createSubscriptionRepository } from '../repositories/subscription-store.js'
import { invitationPrefix, type createAdminInvitations } from './admin-invitations.js'
import type { createTelegramPrivateSearch } from './telegram-private-search.js'

type Client = Pick<
  ReturnType<typeof createTelegramClient>,
  'sendMessage' | 'editMessageText' | 'requestReply' | 'answerCallbackQuery'
>
type Repository = ReturnType<typeof createSubscriptionRepository>
type Collection = Awaited<ReturnType<Repository['listCollections']>>[number]
type Destination = { chatId: number; userId: number; messageId?: number }
type Menu = {
  view?: 'browse' | 'subscriptions'
  filter?: string
  page?: number
  focus?: string
  notice?: string
  showInlineTip?: boolean
}

const collectionId = z.uuid()
const pageSize = 6
const findPrompt = 'Reply with a collection name or part of it.'
const inlineTip =
  'If Stickoji doesn’t appear when you type @, try closing Telegram completely and reopening it.'
export const browseButton = { text: 'Browse Collections', callback_data: 'collections:browse' }
const subscriptionsButton = { text: 'My Subscriptions', callback_data: 'collections:subscriptions' }
const findButton = { text: 'Find by Name', callback_data: 'collections:find' }
const searchAllButton = { text: 'Search in chat', switch_inline_query: '' }
const askButton = { text: 'Ask AI', callback_data: 'search:enable' }
const invitationReplies = {
  granted:
    'You are now a Stickoji administrator. Send /import to add a sticker set or /manage to open the library.',
  already:
    'You already have administrator access. Send /import to add a sticker set or /manage to open the library.',
  unavailable: 'This invitation is no longer available. Ask an owner for a new link.',
  failed: 'Could not check this invitation. Open the link again to retry.',
}

export function subscribeButton({ id, name }: Pick<Collection, 'id' | 'name'>) {
  return { text: `Subscribe to ${name}`, callback_data: `collections:subscribe:${id}` }
}

export function collectionChoices(collections: Collection[]): TelegramButtons {
  const choices = collections.filter((c) => !c.subscribed)
  const buttons = choices.slice(0, 4).map((c) => [subscribeButton(c)])
  if (!choices.length || choices.length > 4) buttons.push([browseButton])
  return buttons
}

function searchButton(name: string, keyword = '') {
  return { text: `Search ${name}`, switch_inline_query: `${normalize(name)} ${keyword}` }
}

function menuFor(collections: Collection[], username: string, options: Menu) {
  const { filter = '', notice, focus } = options
  const subscribed = collections.some((c) => c.subscribed)
  let view = options.view ?? 'browse'
  if (!subscribed) view = 'browse'
  const needle = normalize(filter).toLowerCase()
  const matches = collections.filter((c) => {
    if (view === 'subscriptions') return c.subscribed
    return normalize(c.name).toLowerCase().includes(needle)
  })
  const pages = Math.ceil(matches.length / pageSize)
  let page = options.page ?? 0
  if (focus) page = Math.floor(matches.findIndex((c) => c.id === focus) / pageSize)
  page = Math.max(0, Math.min(page, pages - 1))

  const lines = []
  const buttons: TelegramButtons = []
  if (notice) lines.push(notice)
  if (!collections.length) lines.push('No collections yet. Check back soon.')
  else if (!matches.length) lines.push('No matching collections. Try another name.')
  else if (!subscribed) lines.push('Subscribe below, then send a keyword here to find stickers.')
  else {
    lines.push(`Send a keyword here or type @${username} sleepy in any chat.`)
    if (options.showInlineTip) lines.push('', inlineTip)
    buttons.push([askButton, searchAllButton])
  }
  for (const c of matches.slice(page * pageSize, (page + 1) * pageSize)) {
    if (!c.subscribed) {
      buttons.push([subscribeButton(c)])
      continue
    }
    const row: TelegramButtons[number] = [searchButton(c.name)]
    if (view === 'subscriptions')
      row.push({ text: 'Unsubscribe', callback_data: `collections:unsubscribe:${c.id}` })
    buttons.push(row)
  }

  if (pages > 1) {
    const pageButton = (text: string, index: number) => ({
      text,
      callback_data: `collections:${view}:${index}:${needle}`,
    })
    if (Buffer.byteLength(pageButton('', pages).callback_data) <= 64) {
      lines.push(`Page ${page + 1} of ${pages}`)
      const navigation = []
      if (page > 0) navigation.push(pageButton('‹ Previous', page - 1))
      if (page + 1 < pages) navigation.push(pageButton('Next ›', page + 1))
      buttons.push(navigation)
    } else lines.push(`Showing the first ${pageSize} matches. Try a more specific name.`)
  }
  if (view === 'subscriptions' || needle || !collections.length)
    buttons.push([browseButton, findButton])
  else if (subscribed) buttons.push([findButton, subscriptionsButton])
  else if (pages > 1) buttons.push([findButton])
  return { text: lines.join('\n'), buttons }
}

export function createTelegramCollections(
  client: Client,
  repository: Repository,
  username: string,
  signal: AbortSignal,
  search?: Pick<
    ReturnType<typeof createTelegramPrivateSearch>,
    'clear' | 'resume' | 'inlineKeyword'
  >,
  redeemInvitation?: ReturnType<typeof createAdminInvitations>['redeem'],
  dashboardOrigin?: string,
) {
  const botName = username.toLowerCase()

  async function show({ chatId, userId, messageId }: Destination, options: Menu = {}) {
    const collections = await repository.listCollections(userId).catch(() => undefined)
    if (!collections) {
      await client.sendMessage(chatId, 'Could not load collections. Try again shortly.', signal)
      return
    }
    const { text, buttons } = menuFor(collections, username, options)
    if (messageId !== undefined) {
      try {
        await client.editMessageText(chatId, messageId, text, signal, buttons)
        return
      } catch (error) {
        // Some older messages can no longer be edited. Send one fresh menu instead.
        if (!(error instanceof TelegramApiError) || error.statusCode !== 400) throw error
      }
    }
    await client.sendMessage(chatId, text, signal, buttons)
  }

  async function subscribe(destination: Destination, id: string, key?: string) {
    const { chatId, userId, messageId } = destination
    const result = await repository.subscribe(String(userId), id).catch(() => undefined)
    if (result === undefined) {
      await client.sendMessage(
        chatId,
        'Could not save your subscription. Please try again.',
        signal,
      )
      return
    }
    if (!result) {
      await client.sendMessage(chatId, 'This collection link is unavailable.', signal, [
        [browseButton],
      ])
      return
    }
    let notice = `You are already subscribed to ${result.name}.`
    if (result.created) notice = `Subscribed to ${result.name}.`
    if (messageId !== undefined) {
      await show(destination, { notice, focus: id, showInlineTip: result.created })
      await search?.resume(userId, messageId, id, chatId)
      return
    }
    let keyword
    if (key) keyword = await search?.inlineKeyword(userId, key, id)
    if (result.created) notice += `\n\n${inlineTip}`
    await client.sendMessage(chatId, notice, signal, [
      [searchButton(result.name, keyword)],
      [askButton, browseButton],
    ])
  }

  async function unsubscribe(destination: Destination, id: string) {
    const { chatId, userId } = destination
    const result = await repository.unsubscribe(String(userId), id).catch(() => undefined)
    if (result === undefined) {
      await client.sendMessage(
        chatId,
        'Could not remove your subscription. Please try again.',
        signal,
      )
      return
    }
    let notice = 'This subscription is no longer active.'
    if (result?.removed) {
      await search?.clear(userId)
      notice = `Unsubscribed from ${result.name}.`
    }
    await show(destination, { notice, view: 'subscriptions' })
  }

  async function button(callback: NonNullable<TelegramUpdate['callback_query']>) {
    if (!callback.data?.startsWith('collections:')) return false
    await client.answerCallbackQuery(callback.id, signal)
    if (callback.message?.chat.type !== 'private') return true
    const destination = {
      chatId: callback.message.chat.id,
      userId: callback.from.id,
      messageId: callback.message.message_id,
    }
    const [, action, rawId, ...filter] = callback.data.split(':')
    if (action === 'browse' || action === 'subscriptions') {
      const page = Number(rawId ?? 0)
      if (Number.isSafeInteger(page))
        await show(destination, { view: action, page, filter: filter.join(':') })
    } else if (action === 'find') {
      await client.requestReply(destination.chatId, findPrompt, 'Collection name', signal)
    } else {
      const id = collectionId.safeParse(rawId)
      if (!id.success) return true
      if (action === 'subscribe') await subscribe(destination, id.data)
      if (action === 'unsubscribe') await unsubscribe(destination, id.data)
    }
    return true
  }

  return async function handleCollections({ message, callback_query }: TelegramUpdate) {
    if (callback_query) return button(callback_query)
    if (message?.chat.type !== 'private' || !message.text) return false
    const chatId = message.chat.id
    const userId = message.from?.id
    const [command, ...args] = message.text.trim().split(/\s+/)
    const [name, recipient] = command.toLowerCase().split('@')
    if (recipient && recipient !== botName) return false
    const argument = args.join(' ')
    if (name === '/start' && argument.startsWith(invitationPrefix)) {
      if (userId !== chatId || message.from?.is_bot || !redeemInvitation) return true
      if (command.toLowerCase() !== '/start' && command.toLowerCase() !== '/start@' + botName)
        return true
      const token = argument.slice(invitationPrefix.length)
      const result = await redeemInvitation(String(userId), token).catch(() => 'failed' as const)
      if (dashboardOrigin && (result === 'granted' || result === 'already')) {
        await client.sendMessage(chatId, invitationReplies[result], signal, [
          [{ text: 'Open dashboard', url: dashboardOrigin }],
        ])
      } else {
        await client.sendMessage(chatId, invitationReplies[result], signal)
      }
      return true
    }
    if (userId === undefined) {
      if (name !== '/start') return false
      await client.sendMessage(chatId, 'Welcome to Stickoji!', signal)
      return true
    }

    const destination = { chatId, userId }
    const replied = message.reply_to_message
    if (name === '/start') {
      if (argument.startsWith(collectionStart.retryPrefix)) return false
      if (argument.startsWith(collectionStart.subscribePrefix)) {
        const [rawId, key] = argument
          .slice(collectionStart.subscribePrefix.length)
          .split(/_(?=retry_)/, 2)
        const id = collectionId.safeParse(rawId)
        if (id.success) await subscribe(destination, id.data, key)
        else
          await client.sendMessage(chatId, 'This collection link is unavailable.', signal, [
            [browseButton],
          ])
      } else if (argument === collectionStart.subscriptions) {
        await show(destination, { view: 'subscriptions' })
      } else if (argument === collectionStart.help) {
        await show(destination, {
          notice: 'Try another keyword or describe the sticker with Ask AI.',
          showInlineTip: true,
        })
      } else
        await show(destination, { showInlineTip: !argument || argument === collectionStart.search })
    } else if (name === '/collections') await show(destination, { filter: argument })
    else if (name === '/subscriptions') await show(destination, { view: 'subscriptions' })
    else if (
      !name.startsWith('/') &&
      replied?.text === findPrompt &&
      replied.from?.username?.toLowerCase() === botName
    ) {
      await show(destination, { filter: message.text })
    } else return false
    return true
  }
}
