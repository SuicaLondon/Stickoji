// One mutable list per browser. A missed response or a deletion needs a fresh snapshot.
export function syncFeed<T extends { id: string; redeliverable?: boolean }>(
  rows: T[],
  stamp: (row: T) => string | null = JSON.stringify,
) {
  let cursor = 0
  let previous = new Map<string, string | null>()
  return (since?: string) => {
    const current = new Map(rows.map((row) => [row.id, stamp(row)]))
    const reset = since !== String(cursor) || [...previous.keys()].some((id) => !current.has(id))
    const items = rows.filter(
      (row) => reset || row.redeliverable || current.get(row.id) !== previous.get(row.id),
    )
    if (reset || items.length) cursor++
    previous = current
    return { cursor: String(cursor), reset, items }
  }
}
