import pg from 'pg'
import { migrationConfig } from './platform/database-config.js'
import { migrateDatabase } from './platform/db.js'

async function migrateNeon() {
  const db = new pg.Pool(migrationConfig(process.env))
  try {
    await migrateDatabase(db)
    console.log('Neon migrations applied and pgvector verified.')
  } finally {
    await db.end()
  }
}

try {
  await migrateNeon()
} catch {
  console.error(
    'Neon migration failed. Check DATABASE_URL, DATABASE_URL_UNPOOLED and schema permissions.',
  )
  process.exitCode = 1
}
