import { randomUUID } from 'node:crypto'
import type { KeyError } from '../contracts/openai-keys.js'
import { failure, success } from '../contracts/result.js'
import type { createKeyVault } from '../platform/key-vault.js'
import { testOpenAIKey } from '../platform/openai/client.js'
import type { OpenAIKeyRepository } from '../repositories/openai-key-store.js'

type KeySettings = { priority: number; enabled: boolean }

export function createOpenAIKeyService(
  store: OpenAIKeyRepository,
  vault: ReturnType<typeof createKeyVault>,
  hasEnvironmentKey: boolean,
  probe = testOpenAIKey,
) {
  async function list() {
    const items = await store.list()
    return {
      items,
      encryptionReady: !!vault,
      environmentActive: hasEnvironmentKey && items.length === 0,
    }
  }

  async function add({ apiKey, priority, enabled }: KeySettings & { apiKey: string }) {
    if (!vault) return failure('vault-unavailable')
    const id = randomUUID()
    await store.add({
      id,
      encrypted: vault.encrypt(id, apiKey),
      suffix: apiKey.slice(-4),
      priority,
      enabled,
    })
    return success({ id })
  }

  async function update({ id, ...patch }: Partial<KeySettings> & { id: string }) {
    if (!vault) return failure('vault-unavailable')
    if (!(await store.update(id, patch))) return failure('not-found')
    return success({ ok: true })
  }

  async function remove({ id }: { id: string }) {
    if (!vault) return failure('vault-unavailable')
    if (!(await store.remove(id))) return failure('not-found')
    return success({ ok: true })
  }

  async function test({ id }: { id: string }) {
    if (!vault) return failure('vault-unavailable')
    const record = await store.find(id)
    if (!record) return failure('not-found')
    let error: KeyError | null
    try {
      error = await probe(vault.decrypt(record.id, record.encrypted))
    } catch {
      error = 'unavailable'
    }
    await store.report(record.id, error, true)
    return success({ ok: error === null, error })
  }

  return { list, add, update, remove, test }
}

export type OpenAIKeyService = ReturnType<typeof createOpenAIKeyService>
