import { expect, it, vi } from 'vitest'
import { orm } from '../platform/db.js'
import { administrators } from '../platform/schema.js'
import { createAccessRepository } from '../repositories/access-store.js'
import { testDatabase } from '../testing/test-db.js'
import { createAccessService, type AccessOptions } from './access.js'

it('binds an admin session to the grant present at login, even across a racing revoke', async () => {
  const db = await testDatabase()
  try {
    function dashboard(ownerIds: Set<string>, hosted?: AccessOptions['hosted']) {
      const store = createAccessRepository(db, ownerIds)
      const access = createAccessService(store, {
        hosted,
        ownerIds,
        botUsername: async () => 'TestBot',
        origin: 'https://example.test',
        cookieKey: 'test-only',
        login: {
          authorize: () => 'https://example.test/login',
          exchange: async (userId) => ({ userId, displayName: null }),
        },
      })
      const login = () => access.finish('2', access.begin().proof)
      return { store, access, login }
    }

    const owners = new Set(['1'])
    const { store, access, login } = dashboard(owners, 'production')
    const grant = () => orm(db).insert(administrators).values({ telegram_user_id: 2n })
    await grant()
    // An in-flight login saves its session after the original grant was revoked and replaced.
    const open = store.open
    vi.spyOn(store, 'open').mockImplementationOnce(async (...args) => {
      await access.revoke('2')
      await grant()
      await open(...args)
    })
    const stale = await login()
    expect(stale).toBeTruthy()
    expect(await access.session(stale!)).toBeNull()

    const token = await login()
    expect((await access.session(token!))?.account).toEqual({ userId: '2', role: 'admin' })
    for (const restricted of [dashboard(owners), dashboard(owners, 'preview')]) {
      expect(await restricted.login()).toBeNull()
      expect(await restricted.access.session(token!)).toBeNull()
    }

    const promoted = dashboard(new Set(['1', '2']), 'production')
    expect(await promoted.access.session(token!)).toBeNull()
    const ownerToken = await promoted.login()
    expect((await promoted.access.session(ownerToken!))?.account.role).toBe('owner')
    expect(await access.session(ownerToken!)).toBeNull()
  } finally {
    await db.end()
  }
}, 20_000)
