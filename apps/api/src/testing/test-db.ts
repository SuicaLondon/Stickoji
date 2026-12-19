import { PGlite } from '@electric-sql/pglite'
import type { Pool, QueryArrayConfig } from 'pg'
import { migrationSql } from '../platform/db.js'

// In-process SQL tests simulate vector storage and cosine distance. Docker tests use pgvector.
export async function testDatabase(): Promise<Pool> {
  const pg = new PGlite()
  await pg.exec(`
    CREATE FUNCTION cosine_distance(a text,b text) RETURNS float8 LANGUAGE SQL AS $$
      SELECT 1 - sum(x*y)/sqrt(sum(x*x)*sum(y*y))
      FROM unnest(translate(a,'[]','{}')::float8[], translate(b,'[]','{}')::float8[]) p(x,y)
    $$;
    CREATE OPERATOR <=> (FUNCTION=cosine_distance, LEFTARG=text, RIGHTARG=text);
  `)
  for (const sql of await migrationSql()) {
    await pg.exec(
      sql.replace('CREATE EXTENSION IF NOT EXISTS vector;', '').replaceAll('vector(256)', 'text'),
    )
  }
  // Drizzle requests positional rows. Raw pg queries use the default object rows.
  const query = async (config: string | QueryArrayConfig, args: unknown[] = []) => {
    let sql: string
    let rowMode: QueryArrayConfig['rowMode'] | undefined
    if (typeof config === 'string') {
      sql = config
    } else {
      sql = config.text
      rowMode = config.rowMode
    }
    const result = await pg.query(
      sql.replaceAll('::vector(256)', '::text'),
      args.map((value) => value ?? null),
      { rowMode },
    )
    return { rows: result.rows, rowCount: result.rows.length || result.affectedRows }
  }
  return {
    query,
    connect: async () => ({ query, release: () => {} }),
    end: () => pg.close(),
  } as unknown as Pool
}
