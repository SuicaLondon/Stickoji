import { afterEach, expect, it, vi } from 'vitest'
import { migrationConfig, runtimeConfig } from './database-config.js'
import { createRuntimePool, database } from './db.js'

const host = 'ep-test-abc-pooler.c-2.ap-southeast-1.aws.neon.tech'
const directHost = host.replace('-pooler.', '.')
const pooled = `postgresql://app:pw%40ss@${host}/stickoji?sslmode=require&channel_binding=require`
const direct = `postgres://schema:pw@${directHost}:5432/stickoji?sslmode=verify-full`

afterEach(() => vi.unstubAllEnvs())

it('builds a lazy pool with verified TLS from only the pooled runtime URL', async () => {
  const pool = createRuntimePool({ DATABASE_URL: pooled })
  try {
    expect(pool.totalCount).toBe(0)
    expect(pool.options).toMatchObject({
      host,
      port: 5432,
      database: 'stickoji',
      user: 'app',
      ssl: { rejectUnauthorized: true },
      enableChannelBinding: true,
      max: 4,
      idleTimeoutMillis: 5000,
    })
    expect(pool.options.password).toBe('pw@ss')
    expect(pool.options.connectionString).toBeUndefined()
  } finally {
    await pool.end()
  }
})

it('requires a direct URL on the same endpoint and database for migrations', () => {
  const env = { DATABASE_URL: pooled, DATABASE_URL_UNPOOLED: direct }
  expect(migrationConfig(env)).toMatchObject({
    host: directHost,
    database: 'stickoji',
    user: 'schema',
    ssl: { rejectUnauthorized: true },
    max: 1,
  })
  expect(() => migrationConfig({ DATABASE_URL_UNPOOLED: direct })).toThrow('DATABASE_URL')
  for (const url of [
    undefined,
    pooled,
    direct.replace('ep-test', 'ep-other'),
    direct.replace('/stickoji', '/another'),
    direct.replace('verify-full', 'disable'),
  ]) {
    expect(() => migrationConfig({ ...env, DATABASE_URL_UNPOOLED: url })).toThrow(
      'DATABASE_URL_UNPOOLED',
    )
  }
})

it('rejects unsafe, redirected, malformed and direct URLs without disclosing credentials', () => {
  for (const url of [
    undefined,
    direct,
    pooled.replace('postgresql:', 'https:'),
    pooled.replace('neon.tech', 'neon.tech.example'),
    pooled.replace(host, host + ':5433'),
    pooled.replace('pw%40ss', '%zz'),
    pooled.replace('pw%40ss', ''),
    pooled.replace('/stickoji', '/'),
    pooled.replace('/stickoji', '/a%2Fb'),
    pooled.replace('sslmode=require', 'sslmode=no-verify'),
    pooled + '&sslmode=disable',
    pooled + '&sslrootcert=/some/file',
    pooled + '&host=localhost',
    pooled + '#secret',
  ]) {
    expect(() => runtimeConfig({ DATABASE_URL: url })).toThrowError(
      /^Invalid or missing Neon connection in DATABASE_URL\.$/,
    )
  }
})

it('requires a pooled Neon URL even when local Docker credentials are available', async () => {
  vi.stubEnv('POSTGRES_USER', 'test')
  vi.stubEnv('POSTGRES_PASSWORD', 'test')
  vi.stubEnv('DATABASE_URL', '')
  await expect(database()).rejects.toThrow('DATABASE_URL')
  vi.stubEnv('DATABASE_URL_UNPOOLED', direct)
  await expect(database()).rejects.toThrow('DATABASE_URL')
})

it('keeps disposable tests on Docker even when Neon is configured', async () => {
  vi.stubEnv('DATABASE_URL', pooled)
  vi.stubEnv('POSTGRES_USER', '')
  await expect(database(true)).rejects.toThrow('POSTGRES_USER')
})
