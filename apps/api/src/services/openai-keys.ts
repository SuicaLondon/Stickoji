import { randomUUID } from 'node:crypto'
import type { KeyError } from '../contracts/openai-keys.js'
import { failure, success } from '../contracts/result.js'
import type { createKeyVault } from '../platform/key-vault.js'
import { testOpenAIKey } from '../platform/openai/client.js'
import type { OpenAIKeyRepository, StoredKey } from '../repositories/openai-key-store.js'

type KeySettings = { priority: number; enabled: boolean }

export function createOpenAIKeyService(
  store: OpenAIKeyRepository,
  vault: ReturnType<typeof createKeyVault>,
  hasEnvironmentKey: boolean,
  probe = testOpenAIKey,
) {
  function decrypt(record: StoredKey) {
    try {
      return vault?.decrypt(record.id, record.encrypted)
    } catch {
      // A deployment with the wrong master must leave stored keys intact.
      return undefined
    }
  }

  async function read(id: string) {
    if (!vault) return failure('vault-unavailable')
    const record = await store.find(id)
    if (!record) return failure('not-found')
    const key = decrypt(record)
    if (!key) return failure('vault-unavailable')
    return success(key)
  }

  async function list() {
    const items = await store.list()
    const existing = items.find((item) => !item.deleted)
    return {
      items,
      encryptionReady: existing ? (await read(existing.id)).ok : !!vault,
      environmentActive: hasEnvironmentKey && items.length === 0,
    }
  }

  async function add({ apiKey, priority, enabled }: KeySettings & { apiKey: string }) {
    if (!vault) return failure('vault-unavailable')
    const id = randomUUID()
    const added = await store.add(
      { id, encrypted: vault.encrypt(id, apiKey), suffix: apiKey.slice(-4), priority, enabled },
      (record) => !!decrypt(record),
    )
    if (!added) return failure('vault-unavailable')
    return success({ id })
  }

  async function update({ id, ...patch }: Partial<KeySettings> & { id: string }) {
    const key = await read(id)
    if (!key.ok) return key
    if (!(await store.update(id, patch))) return failure('not-found')
    return success({ ok: true })
  }

  async function remove({ id }: { id: string }) {
    const key = await read(id)
    if (!key.ok) return key
    if (!(await store.remove(id))) return failure('not-found')
    return success({ ok: true })
  }

  async function test({ id }: { id: string }) {
    const key = await read(id)
    if (!key.ok) return key
    let error: KeyError | null
    try {
      error = await probe(key.value)
    } catch {
      error = 'unavailable'
    }
    await store.report(id.toLowerCase(), error, true)
    return success({ ok: error === null, error })
  }

  return { list, add, update, remove, test }
}

export type OpenAIKeyService = ReturnType<typeof createOpenAIKeyService>
