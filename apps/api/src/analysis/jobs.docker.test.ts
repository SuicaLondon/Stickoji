import { expect, test, vi } from 'vitest'
import type { Provider } from '../contracts/inference.js'
import { transaction } from '../platform/db.js'
import { dockerFixture } from '../testing/docker-fixture.js'
import { createAuditRepository } from '../repositories/audit-store.js'
import { createJobRepository, enqueue } from '../repositories/job-store.js'
import { createContextRepository } from '../repositories/context-store.js'
import { createUsageRepository } from '../repositories/usage-store.js'
import { createJobService } from '../services/jobs.js'
import { analysisEstimate, createUsageService } from '../services/usage.js'

test.runIf(process.env.DOCKER_TEST === '1')(
  'job sync includes an older transaction that commits after a newer job was read',
  async () => {
    const { db, dispose } = await dockerFixture()
    try {
      const jobs = createJobRepository(db)
      const {
        rows: [first, second],
      } = await db.query<{ id: string }>(
        "INSERT INTO stickers(digest,format,moving) VALUES ('a','png',false),('b','png',false) RETURNING id",
      )
      const initial = await jobs.syncJobs()
      const cursor = await transaction(db, async (client) => {
        await enqueue(client, first.id)
        // The pool commits the second job on a separate connection while the first is open.
        await jobs.enqueue(second.id)
        const page = await jobs.syncJobs(initial.cursor)
        expect(page.reset).toBe(false)
        expect(page.items.map((job) => job.sticker_id)).toEqual([second.id])
        return page.cursor
      })

      const next = await jobs.syncJobs(cursor)
      expect(next.reset).toBe(false)
      // The second job may be replayed when the cursor includes the older writer.
      expect(next.items.map((job) => job.sticker_id)).toContain(first.id)
    } finally {
      await dispose()
    }
  },
  15000,
)

test.runIf(process.env.DOCKER_TEST === '1')(
  'two PostgreSQL workers cannot reserve the last catalog allowance twice',
  async () => {
    const { db, dispose } = await dockerFixture()
    try {
      const jobs = createJobRepository(db)
      const contexts = createContextRepository(db)
      const ledger = createUsageService(createUsageRepository(db))
      await ledger.configure({ budget: analysisEstimate })
      for (let n = 0; n < 2; n++) {
        const {
          rows: [sticker],
        } = await db.query(
          "INSERT INTO stickers(digest,format,moving) VALUES ($1,'png',false) RETURNING id",
          [String(n)],
        )
        await jobs.enqueue(sticker.id)
      }

      let release!: () => void
      const gate = new Promise<void>((resolve) => {
        release = resolve
      })
      const analyze = vi.fn(async () => {
        await gate
        return {
          value: {
            description: 'A cat',
            text: '',
            characters: ['cat'],
            actions: [],
            emotions: [],
            tags: [],
            intent: [],
            motion: null,
          },
          inputTokens: 100,
          outputTokens: 40,
        }
      })
      const worker = createJobService(jobs, contexts, { analyze, embed: vi.fn() }, async () => [
        Buffer.from('mock'),
      ])
      const workers = [worker.runNext(), worker.runNext()]
      // Keep the winner's full reservation open until its competitor has checked the budget.
      const timeout = setTimeout(release, 3000)
      try {
        expect(await Promise.race(workers)).toBe(false)
        expect((await jobs.listJobs()).map((job) => job.state).sort()).toEqual([
          'paused',
          'running',
        ])
        expect((await ledger.usage()).held).toHaveLength(0)
      } finally {
        clearTimeout(timeout)
        release()
        await Promise.allSettled(workers)
      }
      expect((await Promise.all(workers)).sort()).toEqual([false, true])
      expect(analyze).toHaveBeenCalledTimes(1)
      expect((await ledger.usage()).monthly[0]).toMatchObject({ calls: 1, cost: 30, reserved: 0 })
    } finally {
      await dispose()
    }
  },
  15000,
)

test.runIf(process.env.DOCKER_TEST === '1')(
  'only one worker learns context for a pending set',
  async () => {
    const { db, dispose } = await dockerFixture()
    try {
      const jobs = createJobRepository(db)
      const contexts = createContextRepository(db)
      const {
        rows: [set],
      } = await db.query("INSERT INTO sticker_sets(name) VALUES ('Birds') RETURNING id")
      for (const digest of ['a', 'b']) {
        const {
          rows: [sticker],
        } = await db.query(
          "INSERT INTO stickers(digest,format,moving) VALUES ($1,'png',false) RETURNING id",
          [digest],
        )
        await db.query('INSERT INTO set_stickers VALUES ($1,$2)', [set.id, sticker.id])
        await jobs.enqueue(sticker.id)
      }
      const delays: (number | null)[] = []
      const analyze = vi.fn<Provider['analyze']>(async () => {
        delays.push(await jobs.nextDelay())
        return {
          value: {
            description: 'A bird',
            text: '',
            characters: ['bird'],
            actions: [],
            emotions: [],
            intent: [],
            tags: [],
            motion: null,
          },
          setContext: 'A flock of birds.',
          inputTokens: 20,
          outputTokens: 20,
        }
      })
      const worker = createJobService(jobs, contexts, { analyze, embed: vi.fn() }, async () => [
        Buffer.from('image'),
      ])
      await Promise.all([worker.runNext(), worker.runNext()])
      if (analyze.mock.calls.length === 1) await worker.runNext()
      // Until the first context is ready, the blocked sibling must not keep waking the worker.
      expect(delays[0]).toBeGreaterThan(170_000)
      expect(analyze).toHaveBeenCalledTimes(2)
      expect(analyze.mock.calls[0][1]?.generate?.name).toBe('Birds')
      expect(analyze.mock.calls[1][1]?.generate).toBeUndefined()
      expect(analyze.mock.calls[1][1]?.sets[0].context).toBe('A flock of birds.')
    } finally {
      await dispose()
    }
  },
  15000,
)

test.runIf(process.env.DOCKER_TEST === '1')(
  'two admins checking the same lost attempt hold its charge once',
  async () => {
    const { db, dispose } = await dockerFixture()
    try {
      const {
        rows: [{ id }],
      } = await db.query<{ id: string }>(
        `WITH sticker AS (
           INSERT INTO stickers(digest,format,moving) VALUES ('a','webp',false) RETURNING id
         )
         INSERT INTO jobs(sticker_id,hosted,state,lease_until)
         SELECT id,true,'running',now() FROM sticker RETURNING id`,
      )
      const jobs = createJobRepository(db, { hosted: true })
      const checks = await Promise.all([jobs.retry(id, 'check'), jobs.retry(id, 'check')])
      expect(checks.filter(Boolean)).toMatchObject([{ id, state: 'held' }])
      expect(await jobs.retry(id, 'retry')).toBeNull()
      const { items } = await createAuditRepository(db).list({ limit: 5 })
      expect(items).toMatchObject([{ action: 'analysis.retry', changes: { jobId: id } }])
    } finally {
      await dispose()
    }
  },
  15000,
)
