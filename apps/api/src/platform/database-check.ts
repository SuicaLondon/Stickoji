import { sql } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import * as schema from './schema.js'

export async function checkDatabase(db: NodePgDatabase) {
  await db.transaction(
    async (tx) => {
      // Verify all mapped columns and grants in one request without fetching any records.
      const checks = Object.values(schema).map(
        (table) => sql`EXISTS (${tx.select().from(table).limit(0)})`,
      )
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
