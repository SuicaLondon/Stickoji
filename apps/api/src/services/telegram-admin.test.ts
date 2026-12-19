import { randomUUID } from 'node:crypto'
import type { Pool } from 'pg'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { AdminAction, AdminMenu } from '../contracts/telegram-admin.js'
import { databaseError, orm } from '../platform/db.js'
import { telegramBotState } from '../platform/schema.js'
import type { TelegramButtons } from '../platform/telegram/client.js'
import { createTelegramBotState } from '../repositories/telegram-bot-state.js'
import { dockerFixture } from '../testing/docker-fixture.js'
import { testDatabase } from '../testing/test-db.js'
import { createTelegramAdmin } from './telegram-admin.js'

let db: Pool
let dispose: () => Promise<void>
beforeAll(async () => {
  if (process.env.DOCKER_TEST === '1') {
    const fixture = await dockerFixture('admin_menu_')
    db = fixture.db
    dispose = fixture.dispose
  } else {
    db = await testDatabase()
    dispose = () => db.end()
  }
}, 20_000)
beforeEach(async () => {
  await orm(db).delete(telegramBotState)
})
afterAll(async () => dispose?.())

function menu() {
  const grants = new Map([
    ['20', 'first'],
    ['30', 'second'],
  ])
  const adminGrant = vi.fn(async (id: string) => grants.get(id))
  const replies: string[] = []
  const buttons = new Map<number, { data: string; message_id: number }>()
  const sent = async (id: number, text: string, message_id: number, rows?: TelegramButtons) => {
    replies.push(text)
    const button = rows?.[0]?.[0]
    if (button && 'callback_data' in button)
      buttons.set(id, { data: button.callback_data, message_id })
    return { message_id }
  }
  const client = {
    sendMessage: vi.fn((id: number, text: string, _: AbortSignal, rows?: TelegramButtons) =>
      sent(id, text, replies.length + 1, rows),
    ),
    editMessageText: (
      id: number,
      msg: number,
      text: string,
      _: AbortSignal,
      rows: TelegramButtons,
    ) => sent(id, text, msg, rows),
    sendSticker: vi.fn(async () => ({ message_id: 100 })),
    answerCallbackQuery: vi.fn(async () => true as const),
  }
  const execute = vi.fn(async (action: AdminAction): Promise<AdminMenu> => {
    const result: AdminMenu = {
      text: action.kind,
      rows: [[{ text: 'Open', action: { kind: 'new', name: 'Confidential' } }]],
    }
    if (action.kind === 'new') result.stickerFileId = 'sample-file'
    return result
  })
  // Create a fresh handler and encrypted store for every webhook request.
  const receive = () =>
    createTelegramAdmin(
      client,
      {
        ownerIds: new Set(['10']),
        username: 'ExampleBot',
        databaseError,
        prompts: createTelegramBotState(db, 'fake-server-token').administration,
        adminGrant,
        execute,
      },
      new AbortController().signal,
    )
  let sequence = 0
  const message = (id: number, text = '/manage', type = 'private', sender = id) =>
    receive()({
      update_id: ++sequence,
      message: { chat: { id, type }, from: { id: sender }, text },
    })
  const click = (id: number, { data, message_id } = buttons.get(id)!) =>
    receive()({
      update_id: ++sequence,
      callback_query: {
        id: String(sequence),
        from: { id },
        data,
        message: { chat: { id, type: 'private' }, message_id },
      },
    })
  return { receive, message, click, buttons, execute, grants, adminGrant, client, replies }
}

it('keeps ordinary chat, groups and commands for other bots outside management', async () => {
  const { message, execute, adminGrant, replies } = menu()
  expect(await message(10, 'normal chat')).toBe(false)
  expect(await message(10, '/import')).toBe(false)
  expect(await message(10, '/manage@OtherBot')).toBe(false)
  await message(10, '/manage', 'group')
  await message(10, '/manage', 'private', 20)
  expect(adminGrant).not.toHaveBeenCalled()
  expect(execute).not.toHaveBeenCalled()
  expect(replies).toHaveLength(0)
  await message(90, '/newcollection Team')
  expect(replies.at(-1)).toContain('Only current administrators')
  await message(10, '/newcollection@ExampleBot Team One')
  expect(execute).toHaveBeenCalledExactlyOnceWith({ kind: 'new', name: 'Team One' }, undefined)
})

it('ignores delayed commands and lets import cancellation proceed even if the reply fails', async () => {
  const { message, click, client, execute, receive } = menu()
  await message(20)
  const cancel = {
    update_id: 0,
    message: { chat: { id: 20, type: 'private' }, from: { id: 20 }, text: '/cancel' },
  }
  await receive()(cancel)
  await click(20)
  expect(execute).toHaveBeenCalledTimes(2)
  client.sendMessage.mockRejectedValueOnce(new Error('throttled'))
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    expect(await receive()({ ...cancel, update_id: 100 })).toBe(false)
    expect(warning).toHaveBeenCalledOnce()
  } finally {
    warning.mockRestore()
  }
  await click(20)
  expect(execute).toHaveBeenCalledTimes(2)
})

it('identifies an unavailable preview before presenting the next choices', async () => {
  const { message, click, client, replies } = menu()
  await message(10)
  client.sendSticker.mockRejectedValueOnce(new Error('unavailable'))
  await click(10)
  expect(replies.at(-1)).toContain('Could not show the current sticker preview.')
})

it('ties each opaque single-use button to the sender, message and original grant', async () => {
  const { message, click, buttons, execute, grants, client, replies } = menu()
  await message(20)
  await message(30)
  const original = buttons.get(20)!
  expect(original.data.length).toBeLessThanOrEqual(64)
  expect(original.data).not.toContain('Confidential')
  expect(JSON.stringify(await orm(db).select().from(telegramBotState))).not.toMatch(
    /Confidential|first|second/,
  )
  await click(30, original)
  await click(20, { ...original, message_id: 500 })
  await click(20, { ...original, data: original.data.replace(/:0$/, ':99') })
  expect(execute).toHaveBeenCalledTimes(2)
  await Promise.all([click(20, original), click(20, original)])
  expect(execute).toHaveBeenCalledTimes(3)
  expect(execute).toHaveBeenLastCalledWith(
    { kind: 'new', name: 'Confidential' },
    { userId: '20', grantId: 'first' },
  )
  expect(client.sendSticker).toHaveBeenCalledOnce()
  grants.delete('30')
  await click(30)
  expect(replies.at(-1)).toContain('Only current administrators')
  grants.set('30', 'replacement')
  await click(30)
  expect(replies.at(-1)).toContain('no longer active')
  await message(20, '/cancel')
  await click(20)
  expect(execute).toHaveBeenCalledTimes(3)
})

it('permits only a fresh set preview from a receipt and expires superseded menus', async () => {
  const { message, click, buttons, execute } = menu()
  await message(10)
  const previous = buttons.get(10)!
  const id = randomUUID()
  await click(10, { message_id: 101, data: 'manage:preview:' + id })
  expect(execute).toHaveBeenLastCalledWith(
    { kind: 'analyze', id, type: 'set', reanalyze: false },
    undefined,
  )
  await click(10, previous)
  await click(10, { message_id: 101, data: 'manage:preview:invalid' })
  await orm(db)
    .update(telegramBotState)
    .set({ expiresAt: new Date(0) })
  await click(10)
  expect(execute).toHaveBeenCalledTimes(2)
})
