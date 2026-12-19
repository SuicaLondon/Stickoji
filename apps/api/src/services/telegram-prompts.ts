import { continuationSeconds } from '../contracts/telegram-state.js'

// A local poller receives every update in the same process.
export function localPrompts<T>(sender: (state: T) => number) {
  const entries = new Map<number, { state: T; expires: number }>()
  return {
    save(state: T) {
      entries.set(sender(state), { state, expires: Date.now() + continuationSeconds * 1000 })
    },
    find(chatId: number) {
      const entry = entries.get(chatId)
      if (!entry) return
      if (entry.expires <= Date.now()) {
        entries.delete(chatId)
        return
      }
      return {
        state: entry.state,
        claim: () => entries.get(chatId) === entry && entries.delete(chatId),
      }
    },
  }
}
