import type { PoolConfig } from 'pg'

type NeonUrl = 'DATABASE_URL' | 'DATABASE_URL_UNPOOLED'

function neonConnection(env: NodeJS.ProcessEnv, key: NeonUrl) {
  const url = URL.parse(env[key]?.trim() ?? '')
  const invalid = new Error(`Invalid or missing Neon connection in ${key}.`)
  if (
    !url ||
    (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') ||
    !/^ep-[a-z0-9-]+(?:\.[a-z0-9-]+)+\.neon\.tech$/.test(url.hostname) ||
    url.hostname.split('.')[0].endsWith('-pooler') !== (key === 'DATABASE_URL') ||
    (url.port && url.port !== '5432') ||
    url.hash
  )
    throw invalid

  // Do not pass connectionString to pg. Its URL options can replace the TLS configuration.
  for (const [name, value] of url.searchParams) {
    if (url.searchParams.getAll(name).length !== 1) throw invalid
    if (name === 'sslmode' && (value === 'require' || value === 'verify-full')) continue
    if (name === 'channel_binding' && value === 'require') continue
    throw invalid
  }
  function decode(value: string) {
    try {
      const decoded = decodeURIComponent(value)
      if (decoded && !decoded.includes('\0')) return decoded
    } catch {
      // Never include a malformed credential or URL in an error.
    }
    throw invalid
  }
  const database = decode(url.pathname.slice(1))
  if (database.includes('/')) throw invalid
  return {
    host: url.hostname,
    port: 5432,
    database,
    user: decode(url.username),
    password: decode(url.password),
    ssl: { rejectUnauthorized: true },
    enableChannelBinding: true,
    connectionTimeoutMillis: 10_000,
  }
}

export function runtimeConfig(env: NodeJS.ProcessEnv): PoolConfig {
  return { ...neonConnection(env, 'DATABASE_URL'), max: 4, idleTimeoutMillis: 5000 }
}

export function migrationConfig(env: NodeJS.ProcessEnv): PoolConfig {
  const runtime = neonConnection(env, 'DATABASE_URL')
  const direct = neonConnection(env, 'DATABASE_URL_UNPOOLED')
  // The migration role may have privileges that the runtime role does not need.
  if (runtime.host.replace('-pooler.', '.') !== direct.host || runtime.database !== direct.database)
    throw new Error('DATABASE_URL and DATABASE_URL_UNPOOLED must target the same Neon database.')
  return { ...direct, max: 1 }
}
