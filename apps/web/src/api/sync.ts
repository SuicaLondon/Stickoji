import { queryOptions, replaceEqualDeep, type QueryKey } from '@tanstack/react-query'
import type { Job, Sticker } from '../types/api'
import { post } from './client'
import { keys } from './query-keys'

type Row = { id: string }
export type Snapshot<T> = { cursor: string; items: T[] }
type Changes<T> = Snapshot<T> & { reset: boolean }

// Compare by ID instead of array position so inserting a row preserves the other rows.
function merge<T extends Row>(
  current: T[],
  changes: T[],
  compare: (a: T, b: T) => number,
  omitted?: (item: T) => T,
) {
  if (!changes.length && !omitted) return current
  const updates = new Map(changes.map((item) => [item.id, item]))
  let merged: T[] | undefined
  for (const [index, item] of current.entries()) {
    const update = updates.get(item.id)
    let next = item
    if (update) {
      updates.delete(item.id)
      next = replaceEqualDeep(item, update)
    } else if (omitted) next = omitted(item)
    if (next === item) continue
    merged ??= current.slice()
    merged[index] = next
  }
  // Both lists have immutable sort keys. Only new rows can change their order.
  if (updates.size) {
    merged ??= current.slice()
    for (const item of updates.values()) merged.push(item)
    merged.sort(compare)
  }
  return merged ?? current
}

function syncQuery<T extends Row>(
  queryKey: QueryKey,
  read: (cursor: string | undefined, signal: AbortSignal) => Promise<Changes<T>>,
  compare: (a: T, b: T) => number,
  omitted?: (item: T) => T,
) {
  return queryOptions({
    queryKey,
    structuralSharing: false,
    // Commit the cursor with its rows. A cancelled or failed read advances neither.
    queryFn: async ({ client, signal }) => {
      const previous = client.getQueryData<Snapshot<T>>(queryKey)
      const { cursor, reset, items } = await read(previous?.cursor, signal)
      if (!previous || reset) return { cursor, items }
      const merged = merge(previous.items, items, compare, omitted)
      if (merged === previous.items && cursor === previous.cursor) return previous
      return { cursor, items: merged }
    },
    select: (data: Snapshot<T>) => data.items,
  })
}

const byId = (a: Row, b: Row) => a.id.localeCompare(b.id)

export const stickersQuery = syncQuery<Sticker>(
  keys.stickers,
  (cursor, signal) => post('/stickers/sync', { cursor }, signal),
  byId,
)

export const jobsQuery = syncQuery<Job>(
  keys.jobs,
  (cursor, signal) => post('/jobs/sync', { cursor }, signal),
  (a, b) => b.created_at.localeCompare(a.created_at) || byId(a, b),
  // Every hosted delta includes all jobs eligible for redelivery, even without a write.
  (job) => {
    if (job.redeliverable) return { ...job, redeliverable: false }
    return job
  },
)
