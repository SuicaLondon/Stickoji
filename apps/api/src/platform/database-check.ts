import { sql } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import * as schema from './schema.js'

export async function checkDatabase(db: NodePgDatabase, scope: 'all' | 'local' = 'all') {
  await db.transaction(
    async (tx) => {
      // Polling and the local API still work before the optional webhook tables are installed.
      const checks = Object.values(schema)
        .filter(
          (table) =>
            scope === 'all' ||
            (table !== schema.telegramBotState && table !== schema.telegramUpdates),
        )
        .map((table) => sql`EXISTS (${tx.select().from(table).limit(0)})`)
      const { rows } = await tx.execute(sql`
        SELECT current_setting('transaction_read_only') AS mode,
               '[1,0]'::vector <=> '[0,1]'::vector AS distance,
               ${sql.join(checks, sql`, `)}
      `)
      if (rows[0]?.mode !== 'on' || rows[0].distance !== 1)
        throw new Error('Read-only pgvector check failed.')
    },
    { accessMode: 'read only' },
  )
}
