import { randomBytes, randomUUID } from 'node:crypto'
import { OpenAPIHono } from '@hono/zod-openapi'
import { expect, it, vi } from 'vitest'
import { createKeyVault } from '../../platform/key-vault.js'
import type { OpenAIKeyRepository } from '../../repositories/openai-key-store.js'
import { createOpenAIKeyService } from '../../services/openai-keys.js'
import { registerOpenAIKeyRoutes } from './openai-key-routes.js'

const apiKey = 'sk-synthetic-test-credential'
const id = randomUUID()

function fixture(master = randomBytes(32).toString('base64')) {
  const store = {
    list: vi.fn<OpenAIKeyRepository['list']>().mockResolvedValue([]),
    add: vi.fn<OpenAIKeyRepository['add']>().mockResolvedValue(true),
    update: vi.fn<OpenAIKeyRepository['update']>().mockResolvedValue(true),
    remove: vi.fn<OpenAIKeyRepository['remove']>().mockResolvedValue(true),
    find: vi.fn<OpenAIKeyRepository['find']>(),
    report: vi.fn(),
    candidates: vi.fn(),
    attribute: vi.fn(),
  }
  const app = new OpenAPIHono()
  const probe = vi.fn().mockResolvedValue(null)
  const wake = vi.fn()
  const vault = createKeyVault(master)
  registerOpenAIKeyRoutes(app, createOpenAIKeyService(store, vault, true, probe), wake)
  const list = async () => (await app.request('/openai-keys')).json()
  async function post(action: string, input: unknown, status = 200) {
    const response = await app.request('/openai-keys/' + action, {
      method: 'POST',
      body: JSON.stringify(input),
      headers: { 'Content-Type': 'application/json' },
    })
    expect(response.status).toBe(status)
    const body = await response.json()
    expect(JSON.stringify(body)).not.toContain(apiKey)
    return body
  }
  return { list, post, vault, store, probe, wake }
}

it('masks stored credentials, wakes on writes and keeps the environment fallback retired', async () => {
  const { list, post, store, wake, vault } = fixture()
  expect(await list()).toMatchObject({ encryptionReady: true, environmentActive: true })
  const added = await post('add', { apiKey })
  const [row] = store.add.mock.calls[0]
  expect(added).toEqual({ id: row.id })
  expect(row).toMatchObject({ enabled: true, priority: 100, suffix: 'tial' })
  expect(JSON.stringify(row)).not.toContain(apiKey)
  expect(vault!.decrypt(row.id, row.encrypted)).toBe(apiKey)
  store.find.mockResolvedValue(row)
  await post('update', { id: row.id, enabled: false, priority: 0 })
  expect(store.update).toHaveBeenCalledWith(row.id, { enabled: false, priority: 0 })
  await post('delete', added)
  expect(wake).toHaveBeenCalledTimes(3)
  store.list.mockResolvedValue([
    {
      ...row,
      deleted: true,
      enabled: false,
      calls: 1,
      cost: 3,
      reserved: 0,
      inputTokens: 30,
      outputTokens: 0,
      lastError: null,
      lastErrorAt: null,
    },
  ])
  const history = await list()
  expect(history).toMatchObject({ environmentActive: false, items: [{ deleted: true, cost: 3 }] })
  expect(JSON.stringify(history)).not.toContain(row.encrypted)
})

it('probes only the selected key and records sanitized results without dispatching work', async () => {
  const { post, store, wake, probe, vault } = fixture()
  await post('test', { id }, 404)
  store.find.mockResolvedValue({ id, encrypted: vault!.encrypt(id, apiKey) })
  probe.mockRejectedValueOnce(new Error(apiKey))
  expect(await post('test', { id })).toEqual({ ok: false, error: 'unavailable' })
  expect(store.report).toHaveBeenCalledWith(id, 'unavailable', true)
  expect(await post('test', { id })).toEqual({ ok: true, error: null })
  expect(store.report).toHaveBeenCalledWith(id, null, true)
  expect(probe).toHaveBeenCalledWith(apiKey)
  expect(wake).not.toHaveBeenCalled()
})

it('never echoes invalid fields and keeps key management read only without a master key', async () => {
  const { post, list, store, wake } = fixture('')
  expect(await list()).toMatchObject({ encryptionReady: false, environmentActive: true })
  await post('add', { apiKey, [apiKey]: 'oops' }, 400)
  await post('add', { apiKey: apiKey + '\ninjected' }, 400)
  await post('add', { apiKey, priority: -1 }, 400)
  await post('update', { id }, 400)
  await post('update', { id, apiKey }, 400)
  await post('add', { apiKey }, 409)
  await post('update', { id, enabled: false }, 409)
  await post('delete', { id }, 409)
  await post('test', { id }, 409)
  expect(store.add).not.toHaveBeenCalled()
  expect(wake).not.toHaveBeenCalled()
})
