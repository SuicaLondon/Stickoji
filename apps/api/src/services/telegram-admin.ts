import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import type { AdminAction, AdminGrant, AdminMenu, AdminState } from '../contracts/telegram-admin.js'
import type { createTelegramClient, TelegramUpdate } from '../platform/telegram/client.js'
import { RevokedGrant } from '../platform/audit-actor.js'
import type { createTelegramBotState } from '../repositories/telegram-bot-state.js'
import { localPrompts } from './telegram-prompts.js'

type Client = Pick<
  ReturnType<typeof createTelegramClient>,
  'sendMessage' | 'editMessageText' | 'sendSticker' | 'answerCallbackQuery'
>
type Options = {
  ownerIds: ReadonlySet<string>
  adminGrant(userId: string): Promise<string | undefined>
  username: string
  prompts?: ReturnType<typeof createTelegramBotState>['administration']
  execute(action: AdminAction, grant?: AdminGrant): Promise<AdminMenu>
  databaseError(error: Error): string | undefined
}

export const button = (text: string, action: AdminAction) => ({ text, action })
export const home = button('Manage library', { kind: 'home' })

const expired = 'This menu is no longer active. Send /manage for a fresh one.'

export function createTelegramAdmin(client: Client, options: Options, signal: AbortSignal) {
  const prompts = options.prompts ?? localPrompts<AdminState>((state) => state.chatId)

  async function show(
    chatId: number,
    updateId: number,
    menu: AdminMenu,
    grant?: AdminGrant,
    messageId?: number,
  ) {
    const nonce = randomBytes(12).toString('base64url')
    const actions: AdminAction[] = []
    const buttons = menu.rows.map((row) =>
      row.map(({ text, action }) => {
        const index = actions.push(action) - 1
        return { text, callback_data: `manage:${nonce}:${index}` }
      }),
    )
    let text = menu.text
    if (menu.stickerFileId) {
      try {
        await client.sendSticker(chatId, menu.stickerFileId, signal)
      } catch {
        text = 'Could not show the current sticker preview.\n' + text
      }
      messageId = undefined
    }
    if (messageId !== undefined) {
      await client.editMessageText(chatId, messageId, text, signal, buttons)
    } else {
      const sent = await client.sendMessage(chatId, text, signal, buttons)
      messageId = sent.message_id
    }
    if (actions.length) await prompts.save({ chatId, updateId, grant, messageId, nonce, actions })
  }

  return async function handleAdmin({
    update_id: updateId,
    message,
    callback_query: callback,
  }: TelegramUpdate) {
    const [command, ...args] = message?.text?.trim().split(/\s+/) ?? []
    const [name, recipient] = command?.toLowerCase().split('@') ?? []
    if (callback) {
      if (!callback.data?.startsWith('manage:')) return false
    } else {
      if (!['/manage', '/newcollection', '/cancel'].includes(name)) return false
      if (recipient !== undefined && recipient !== options.username.toLowerCase()) return false
    }
    const sender = callback?.from ?? message?.from
    const chat = callback?.message?.chat ?? message?.chat
    if (!sender || sender.is_bot || chat?.type !== 'private' || chat.id !== sender.id) return true
    const chatId = chat.id
    const reply = (text: string) => client.sendMessage(chatId, text, signal)
    if (callback) await client.answerCallbackQuery(callback.id, signal).catch(() => undefined)
    // Always pass cancellation through to imports, even if Telegram rejects the reply.
    if (!callback && name === '/cancel') {
      try {
        const pending = await prompts.find(chatId)
        if (pending && updateId > pending.state.updateId && (await pending.claim()))
          await reply('Management menu closed.')
      } catch {
        console.warn('Could not complete the management cancellation reply.')
      }
      return false
    }
    try {
      const userId = String(chatId)
      let grant: AdminGrant | undefined
      if (!options.ownerIds.has(userId)) {
        const grantId = await options.adminGrant(userId)
        if (!grantId) throw new RevokedGrant()
        grant = { userId, grantId }
      }
      const pending = await prompts.find(chatId)
      if (pending && updateId <= pending.state.updateId) return true
      let action: AdminAction = { kind: 'home' }
      let messageId: number | undefined
      if (callback && !callback.data?.startsWith('manage:preview:')) {
        const state = pending?.state
        const match = /^manage:([\w-]+):(\d+)$/.exec(callback.data ?? '')
        const selected = match && state?.actions[Number(match[2])]
        if (
          !pending ||
          !state ||
          !match ||
          !selected ||
          state.nonce !== match[1] ||
          state.chatId !== chatId ||
          state.messageId !== callback.message?.message_id ||
          state.grant?.grantId !== grant?.grantId ||
          !(await pending.claim())
        ) {
          await reply(expired)
          return true
        }
        action = selected
        messageId = state.messageId
      } else {
        if (callback) {
          // Receipts only open a preview. A paid confirmation always comes from saved state.
          const set = z.uuid().safeParse(callback.data?.slice('manage:preview:'.length))
          if (!set.success) {
            await reply(expired)
            return true
          }
          action = { kind: 'analyze', type: 'set', id: set.data, reanalyze: false }
        } else if (name === '/newcollection') {
          action = { kind: 'new', name: args.join(' ') }
        }
        if (pending && !(await pending.claim())) return true
      }
      const menu = await options.execute(action, grant)
      await show(chatId, updateId, menu, grant, messageId)
    } catch (error) {
      let reason = 'Could not finish. Check /manage for the latest status before trying again.'
      if (error instanceof RevokedGrant) reason = 'Only current administrators can manage stickers.'
      else if (error instanceof Error && options.databaseError(error) === 'duplicate')
        reason = 'That collection name is taken. Try /newcollection with a different name.'
      else if (error instanceof Error && options.databaseError(error) === 'missing-reference')
        reason = 'That item is no longer available. Send /manage to refresh.'
      await reply(reason)
    }
    return true
  }
}
