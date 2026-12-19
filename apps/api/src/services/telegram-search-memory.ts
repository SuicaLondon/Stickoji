import type { SearchConstraints } from '../contracts/inference.js'

export type SearchInput = {
  mode: 'keyword' | 'ask' | 'offer'
  query: string
  collectionId?: string
  clues?: SearchConstraints
}

type Entry = { input: SearchInput; timer: NodeJS.Timeout }
const lifetimeMs = 10 * 60_000

// Links and buttons carry opaque keys. Only the original sender can resume a search.
export function createSearchMemory() {
  const senders = new Map<number, Map<string, Entry>>()

  function clear(userId: number) {
    for (const entry of senders.get(userId)?.values() ?? []) clearTimeout(entry.timer)
    senders.delete(userId)
  }

  function take(userId: number, key: string) {
    const items = senders.get(userId)
    const entry = items?.get(key)
    if (!items || !entry) return
    clearTimeout(entry.timer)
    items.delete(key)
    if (!items.size) senders.delete(userId)
    return entry.input
  }

  function remember(userId: number, key: string, input: SearchInput) {
    const items = senders.get(userId) ?? new Map<string, Entry>()
    const oldest = items.keys().next().value
    if (items.size >= 32 && oldest) take(userId, oldest)
    take(userId, key)
    const timer = setTimeout(() => take(userId, key), lifetimeMs).unref()
    items.set(key, { input, timer })
    senders.set(userId, items)
  }

  // Replies may branch. A button that can spend an AI turn is single-use.
  function reply(userId: number, messageId: number) {
    return senders.get(userId)?.get('reply:' + messageId)?.input
  }

  return { clear, remember, reply, take }
}
