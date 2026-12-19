import type { SearchConstraints } from './inference.js'

export const continuationSeconds = 10 * 60
export const maxSearchEntries = 32

export type SearchInput = {
  mode: 'keyword' | 'ask' | 'offer'
  query: string
  collectionId?: string
  clues?: SearchConstraints
}

type Collection = { id: string; name: string }
export type ImportState = {
  sender: { chatId: number; updateId: number; grant?: { userId: string; grantId: string } }
} & (
  | { stage: 'picking'; messageId: number; collections: Collection[] }
  | { stage: 'waiting'; messageId: number; collection: Collection }
  | { stage: 'selected'; collection: Collection }
)
