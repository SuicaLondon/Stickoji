import { eq, sql } from 'drizzle-orm'
import type { orm } from '../platform/db.js'
import { dashboardSyncResets } from '../platform/schema.js'

// A writer can commit after a newer transaction. Resume at the oldest open transaction,
// inclusively, so a later read may replay a row but cannot skip that writer. Read the
// boundary and the rows in one statement so they share a snapshot and a DB round trip.
export function syncWindow(
  store: ReturnType<typeof orm>,
  resource: 'jobs' | 'stickers',
  cursor = '0',
) {
  const boundary = sql`pg_snapshot_xmin(pg_current_snapshot())::text`
  const previous = sql`${cursor}::bigint`
  // An aggregate yields a single boundary even before the first deletion. A missing or
  // future cursor, or a deletion since the last read, requires a replacement snapshot.
  return store
    .select({
      cursor: sql<string>`${boundary}`.as('sync_cursor'),
      since: sql<number>`case
        when ${previous} > coalesce(max(${dashboardSyncResets.sync_xid}), 0)
          and ${previous} <= ${boundary}::bigint then ${previous}
        else 0 end`
        .mapWith(Number)
        .as('sync_since'),
    })
    .from(dashboardSyncResets)
    .where(eq(dashboardSyncResets.resource, resource))
    .as('sync_window')
}

// The left join returns the boundary with a null item when nothing changed.
export function syncPage<T extends { id: string }>(
  rows: { cursor: string; since: number; item: T | null }[],
) {
  const { cursor, since } = rows[0]
  const items: T[] = []
  for (const { item } of rows) {
    if (item?.id) items.push(item)
  }
  return { cursor, reset: since === 0, items }
}
