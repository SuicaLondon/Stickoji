import { eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { reservation } from '../../../shared/analysis-cost.js'
import { orm } from '../platform/db.js'
import { usageEvents } from '../platform/schema.js'
import { dockerFixture } from '../testing/docker-fixture.js'
import { createAuditRepository } from './audit-store.js'
import { createUsageRepository } from './usage-store.js'

describe.runIf(process.env.DOCKER_TEST === '1')('shared monthly AI budget', () => {
  let fixture: Awaited<ReturnType<typeof dockerFixture>>
  beforeEach(async () => {
    fixture = await dockerFixture('shared_budget_')
  }, 15000)
  afterEach(async () => fixture.dispose())

  const charge = { outcome: 'success', cost: 1, input_tokens: 10, output_tokens: 0 } as const

  it('serializes query, agent and draft reservations and releases the unused amount', async () => {
    const { db } = fixture
    const api = createUsageRepository(db)
    const bot = createUsageRepository(db)
    await api.configure({ budget: reservation.analysis + reservation.embedding - 1 })
    const [query, agent, draft] = await Promise.all([
      bot.reserveSearch('query', 'test', reservation.embedding),
      bot.reserveSearch('agent', 'test', reservation.analysis),
      api.reserveDraft('test', reservation.analysis),
    ])
    expect([query, agent, draft].filter(Boolean)).toHaveLength(1)
    const [winner] = await orm(db).select().from(usageEvents)
    if (draft) await api.settleDraft(draft, Date.now(), charge)
    else await bot.settle(winner.id, Date.now(), charge)
    expect(await bot.reserveSearch('agent', 'test', reservation.analysis)).toBeDefined()
    expect(await api.reserveSearch('query', 'test', reservation.embedding)).toBeUndefined()
  })

  it('starts a new UTC month without hiding old unresolved charges', async () => {
    const { db } = fixture
    const ledger = createUsageRepository(db)
    await ledger.configure({ budget: 100 })
    const event = { operation: 'agent', model: 'test' } as const
    const lastMonth = sql`date_trunc('month', now(), 'UTC') - interval '1 second'`
    const [hold] = await orm(db)
      .insert(usageEvents)
      .values([
        { ...event, created_at: lastMonth, outcome: 'uncertain', reserved: 30, held: true },
        { ...event, created_at: lastMonth, outcome: 'success', cost: 70 },
        {
          ...event,
          created_at: sql`date_trunc('month', now(), 'UTC')`,
          outcome: 'success',
          cost: 10,
        },
      ])
      .returning()
    expect(await ledger.reserveDraft('test', 91)).toBeUndefined()
    expect(await ledger.reserveDraft('test', 90)).toBeDefined()
    expect((await ledger.usage()).held).toMatchObject([{ id: hold.id, reserved: 30 }])
  })

  it('holds an orphaned interactive attempt once and allows exactly one reconciliation', async () => {
    const { db } = fixture
    const ledger = createUsageRepository(db)
    const store = orm(db)
    const event = { operation: 'query', model: 'test', reserved: 20 } as const
    const [expired] = await store
      .insert(usageEvents)
      .values([{ ...event, created_at: sql`now() - interval '4 minutes'` }, event])
      .returning()
    const reports = await Promise.all([ledger.usage(), ledger.usage()])
    for (const report of reports) {
      expect(report.held).toMatchObject([{ id: expired.id, job_id: null, reserved: 20 }])
    }
    const reconciled = await Promise.all([
      ledger.reconcileHeldCharge(expired.id, 7),
      ledger.reconcileHeldCharge(expired.id, 9),
    ])
    expect(reconciled.filter(Boolean)).toHaveLength(1)
    expect(await ledger.settle(expired.id, Date.now(), charge)).toBe(false)
    expect((await ledger.usage()).held).toEqual([])
    const [settled] = await store.select().from(usageEvents).where(eq(usageEvents.id, expired.id))
    expect(settled).toMatchObject({ cost: [7, 9][reconciled.indexOf(true)], reserved: 0 })
    const { items } = await createAuditRepository(db).list({ targetId: expired.id, limit: 10 })
    expect(items).toMatchObject([{ action: 'usage.reconcile', changes: { cost: settled.cost } }])
  })
})
