import { afterEach, expect, it, vi } from 'vitest'
import { job, sticker } from '../../testing/fixtures'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.resetModules()
})

it('selects only supported failed and paused jobs and estimates their remaining stages', async () => {
  vi.stubEnv('MODE', 'preview')
  vi.stubEnv('VITE_CATALOG_EDITS', 'true')
  vi.stubEnv('VITE_DASHBOARD_MEDIA', 'true')
  vi.stubEnv('VITE_STICKER_ANALYSIS', 'true')
  const { retrySelection } = await import('./retry-stopped')
  const stickers = new Map([
    ['s1', sticker('s1', { telegramBacked: true, format: 'webp', moving: false })],
  ])
  const jobs = [
    job('failed', { state: 'failed' }),
    job('done', { state: 'completed' }),
    job('active', { state: 'running' }),
    job('waiting'),
    job('held', { state: 'held' }),
    job('review', { state: 'review' }),
    job('running', { state: 'running', redeliverable: true }),
    job('queued', { redeliverable: true }),
    job('missing', { state: 'paused', sticker_id: 'other' }),
    job('paused', { state: 'paused', stage: 'embedding' }),
  ]
  expect(retrySelection(jobs, stickers)).toEqual({
    ids: ['failed', 'paused'],
    analyses: 1,
    estimatedMicros: 5200,
  })
})

it.each([
  { count: 2, keepalive: true },
  { count: 2000, keepalive: false },
])(
  'sends $count IDs in one request within browser keepalive limits',
  async ({ count, keepalive }) => {
    const { post } = await import('../../api/client')
    const ids = Array.from({ length: count }, () => crypto.randomUUID())
    const send = vi.fn(async () => Response.json({ accepted: count, unconfirmed: 0, skipped: 0 }))
    vi.stubGlobal('fetch', send)
    await post('/jobs/retry-batch', { ids })
    expect(send).toHaveBeenCalledExactlyOnceWith(
      '/api/jobs/retry-batch',
      expect.objectContaining({ keepalive, body: JSON.stringify({ ids }) }),
    )
  },
)
