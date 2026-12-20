import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import pg, { type Pool, type PoolClient } from 'pg'
import { DrizzleQueryError } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { runtimeConfig } from './database-config.js'
import { checkDatabase } from './database-check.js'

const migrations = new URL('../../migrations/', import.meta.url)

// Bind queries to the caller's pool or its already checked-out transaction client.
export function orm(client: Pool | PoolClient) {
  return drizzle({ client })
}

export class DuplicateName extends Error {}

export function databaseError(error: Error) {
  if (error instanceof DuplicateName) return 'duplicate'
  let cause = error
  if (error instanceof DrizzleQueryError && error.cause instanceof Error) cause = error.cause
  if ('code' in cause) {
    if (cause.code === '23505') return 'duplicate'
    if (cause.code === '23503') return 'missing-reference'
  }
}

// Disposable test schemas and the walkthrough always stay on loopback.
function createTestPool() {
  const user = process.env.POSTGRES_USER?.trim()
  const password = process.env.POSTGRES_PASSWORD
  if (!user || !password)
    throw new Error('Set POSTGRES_USER and POSTGRES_PASSWORD in .env (see .env.example).')
  return new pg.Pool({
    host: '127.0.0.1',
    port: 55432,
    database: 'sticko_test',
    user,
    password,
    connectionTimeoutMillis: 3000,
  })
}

// Creating a runtime pool must not wake Neon or run schema changes.
export function createRuntimePool(env: NodeJS.ProcessEnv) {
  const pool = new pg.Pool(runtimeConfig(env))
  pool.on('error', () => console.warn('An idle PostgreSQL connection closed unexpectedly.'))
  return pool
}

export async function migrateDatabase(db: Pool) {
  await migrate(orm(db), { migrationsFolder: fileURLToPath(migrations) })
  await db.query("SELECT '[1]'::vector")
}

export async function database(test = false, scope: 'local' | 'all' = 'local') {
  const db = test ? createTestPool() : createRuntimePool(process.env)
  try {
    if (test) await migrateDatabase(db)
    else await checkDatabase(orm(db), scope)
    return db
  } catch (error) {
    await db.end()
    throw error
  }
}

// Test databases apply the same files in journal order without Drizzle bookkeeping.
export async function migrationSql() {
  const journal = JSON.parse(await readFile(new URL('meta/_journal.json', migrations), 'utf8'))
  return Promise.all(
    (journal.entries as { tag: string }[]).map((entry) =>
      readFile(new URL(entry.tag + '.sql', migrations), 'utf8'),
    ),
  )
}

export async function transaction<T>(db: Pool, fn: (client: PoolClient) => Promise<T>) {
  const client = await db.connect()
  try {
    await client.query('BEGIN')
    const value = await fn(client)
    await client.query('COMMIT')
    return value
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}
