import { database } from './platform/db.js'

try {
  const db = await database(false, 'all')
  await db.end()
  console.log('Read-only Neon check passed for the runtime schema and pgvector.')
} catch {
  console.error('Neon check failed. Check the pooled DATABASE_URL, migrations and read access.')
  process.exitCode = 1
}
