import { setTimeout } from 'node:timers/promises'
import { auditActor, displayName } from '../platform/audit-actor.js'
import {
  TelegramApiError,
  type createTelegramClient,
  type TelegramUpdate,
} from '../platform/telegram/client.js'
import type { createTelegramCollections } from './telegram-collections.js'
import type { createTelegramInlineSearch } from './telegram-inline-search.js'
import type { createTelegramPrivateSearch } from './telegram-private-search.js'

type Client = Pick<ReturnType<typeof createTelegramClient>, 'getUpdates'>
type BotHandlers = {
  handleAdmin?: (update: TelegramUpdate) => Promise<boolean>
  handleCollections?: ReturnType<typeof createTelegramCollections>
  handleImport?: (update: TelegramUpdate) => Promise<void>
  inline?: ReturnType<typeof createTelegramInlineSearch>
  privateSearch?: ReturnType<typeof createTelegramPrivateSearch>
}

function withSender(update: TelegramUpdate, run: () => Promise<void>) {
  const sender = update.callback_query?.from ?? update.message?.from
  if (!sender) return run()
  const name = [sender.first_name, sender.last_name].filter(Boolean).join(' ')
  return auditActor.run(
    {
      source: 'telegram',
      userId: String(sender.id),
      displayName: displayName(name || sender.username),
    },
    run,
  )
}

// A poller can keep receiving updates while a private search runs. Webhooks must await it.
export function handlePrivateUpdate(
  update: TelegramUpdate,
  handlers: BotHandlers,
  onBackgroundError?: () => void,
) {
  return withSender(update, async () => {
    if (await handlers.handleAdmin?.(update)) return
    if (await handlers.handleCollections?.(update)) return
    await handlers.handleImport?.(update)
    const search = handlers.privateSearch?.receive(update)
    if (onBackgroundError) void search?.catch(onBackgroundError)
    else await search
  })
}

export async function runTelegramBot(
  client: Client,
  signal: AbortSignal,
  handlers: BotHandlers = {},
) {
  let offset: number | undefined

  while (!signal.aborted) {
    let updates
    try {
      updates = await client.getUpdates(offset, signal)
    } catch (error) {
      if (signal.aborted) return
      if (!(error instanceof TelegramApiError)) throw error
      if (error.statusCode === 401 || error.statusCode === 409) throw error
      console.warn('Telegram polling failed. Retrying shortly.')
      await setTimeout(2000, undefined, { signal }).catch(() => undefined)
      continue
    }

    for (const update of updates) {
      if (signal.aborted) return
      offset = update.update_id + 1
      if (update.inline_query) {
        handlers.inline?.receive(update.inline_query)
        continue
      }
      try {
        await handlePrivateUpdate(update, handlers, () => {
          if (!signal.aborted) console.warn('Telegram could not complete a private search.')
        })
      } catch (error) {
        if (signal.aborted) return
        if (!(error instanceof TelegramApiError)) throw error
        console.warn('Telegram could not complete a bot request.')
      }
    }
  }
}
