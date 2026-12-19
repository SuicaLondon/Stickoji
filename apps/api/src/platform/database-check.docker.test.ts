import { expect, it } from 'vitest'
import { dockerFixture } from '../testing/docker-fixture.js'
import { checkDatabase } from './database-check.js'
import { orm } from './db.js'

it.runIf(process.env.DOCKER_TEST === '1')(
  'checks pgvector and catches an incomplete runtime schema without repairing it',
  async () => {
    const { db, dispose } = await dockerFixture('runtime_check_')
    try {
      await checkDatabase(orm(db))
      await db.query('ALTER TABLE telegram_updates RENAME COLUMN waiting_sender TO unavailable')
      await checkDatabase(orm(db), 'local')
      await expect(checkDatabase(orm(db))).rejects.toThrow()
      await db.query('ALTER TABLE telegram_updates RENAME COLUMN unavailable TO waiting_sender')
      await db.query('ALTER TABLE usage_events RENAME COLUMN key_id TO missing_key_id')
      await expect(checkDatabase(orm(db))).rejects.toThrow()
      await db.query('SELECT missing_key_id FROM usage_events LIMIT 0')
    } finally {
      await dispose()
    }
  },
  15_000,
)
