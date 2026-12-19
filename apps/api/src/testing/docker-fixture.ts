import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { database, migrationSql } from '../platform/db.js'

// Only the generated schema in sticko_test is disposable. The extension lives in public.
export async function dockerFixture(prefix = 'check_') {
  const control = await database(true)
  const schema = prefix + randomUUID().replaceAll('-', '')

  const db = new pg.Pool({
    ...control.options,
    password: control.options.password,
    options: `-c search_path=${schema},public`,
  })
  try {
    await control.query(`CREATE SCHEMA ${schema}`)
    for (const sql of await migrationSql()) await db.query(sql)

    return { db, dispose }
  } catch (error) {
    await dispose()
    throw error
  }
  async function dispose() {
    await db.end()
    try {
      await control.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`)
    } finally {
      await control.end()
    }
  }
}
