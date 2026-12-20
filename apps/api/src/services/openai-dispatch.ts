import type { KeySource } from '../contracts/openai-keys.js'
import { createKeyVault } from '../platform/key-vault.js'
import { withOpenAIKeys } from '../platform/openai/client.js'
import type { OpenAIKeyRepository } from '../repositories/openai-key-store.js'
import { createOpenAIKeyService } from './openai-keys.js'

export type Dispatch = <T>(attemptId: string, call: () => Promise<T>) => Promise<T>
export type OpenAIConfig = {
  OPENAI_API_KEY?: string
  OPENAI_KEY_ENCRYPTION_KEY?: string
}

export function hostedOpenAIConfig(env: NodeJS.ProcessEnv): OpenAIConfig {
  const { OPENAI_API_KEY, OPENAI_KEY_ENCRYPTION_KEY } = env
  // A malformed master must not take down sign-in, imports or keyword search.
  try {
    createKeyVault(OPENAI_KEY_ENCRYPTION_KEY)
    return { OPENAI_API_KEY, OPENAI_KEY_ENCRYPTION_KEY }
  } catch {
    return { OPENAI_API_KEY }
  }
}

// Standalone tests and the isolated live benchmark supply their own provider.
export const direct: Dispatch = (_, call) => call()

export function createOpenAIAccounts(store: OpenAIKeyRepository, env: OpenAIConfig) {
  const vault = createKeyVault(env.OPENAI_KEY_ENCRYPTION_KEY)
  const legacy = env.OPENAI_API_KEY?.trim()

  // Keep a single reservation through confirmed rejections. Recheck the chosen key
  // and attach its ID to the pending charge before each network attempt.
  const dispatch: Dispatch = (attemptId, call) => {
    const encrypted = new Map<string, string>()
    const source: KeySource = {
      async candidates() {
        const rows = await store.candidates()
        if (!rows && legacy) return ['environment']
        if (!rows || !vault) return []
        for (const row of rows) encrypted.set(row.id, row.encrypted)
        return [...encrypted.keys()]
      },
      async select(id) {
        let key
        if (id === 'environment') key = legacy
        const envelope = encrypted.get(id)
        if (envelope && vault) key = vault.decrypt(id, envelope)
        if (!key) throw new Error('Key unavailable.')
        const status = await store.attribute(attemptId, id)
        if (status === 'inactive') return null
        if (status !== 'assigned') throw new Error('Key unavailable.')
        return key
      },
      report: store.report,
    }
    return withOpenAIKeys(source, call)
  }
  return { dispatch, keys: createOpenAIKeyService(store, vault, !!legacy) }
}
