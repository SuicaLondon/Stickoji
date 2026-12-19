import { afterEach, expect, it, vi } from 'vitest'
import { job, sticker } from '../../testing/fixtures'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.resetModules()
})

function hostedBuild(analysis: boolean) {
  vi.stubEnv('MODE', 'preview')
  vi.stubEnv('VITE_CATALOG_EDITS', 'true')
  vi.stubEnv('VITE_DASHBOARD_MEDIA', 'true')
  vi.stubEnv('VITE_STICKER_ANALYSIS', String(analysis))
}

const still = sticker('s1', { format: 'webp', telegramBacked: true })
const moving = sticker('s2', { format: 'webp', moving: true, telegramBacked: true })

it('keeps hosted analysis off unless the production build opts in', async () => {
  hostedBuild(false)
  const { canAnalyzeSticker } = await import('../../dashboard')
  expect(canAnalyzeSticker(still)).toBe(false)
})

it('permits only static WebP stickers in the enabled hosted dashboard', async () => {
  hostedBuild(true)
  const { canAnalyzeSticker } = await import('../../dashboard')
  expect(canAnalyzeSticker(still)).toBe(true)
  expect(canAnalyzeSticker(moving)).toBe(false)
  expect(canAnalyzeSticker(sticker('png', { telegramBacked: true }))).toBe(false)
  expect(canAnalyzeSticker(sticker('legacy', { format: 'webp' }))).toBe(false)
  expect(canAnalyzeSticker({ ...still, telegramBacked: false })).toBe(false)
  expect(canAnalyzeSticker(undefined)).toBe(false)
})

it('follows only active eligible jobs and never extends the deadline on refresh', async () => {
  hostedBuild(true)
  const { pendingDeadlines } = await import('./hosted-progress')
  const jobs = [
    job('active'),
    job('moving', { sticker_id: 's2' }),
    job('completed', { state: 'completed' }),
    job('review', { state: 'review' }),
    job('paused', { state: 'paused' }),
    job('failed', { state: 'failed' }),
    job('held', { state: 'held' }),
  ]
  const now = Date.parse(jobs[0].created_at)
  const first = pendingDeadlines(jobs, [still, moving], undefined, now)
  expect([...first.keys()]).toEqual(['active'])
  const deadline = first.get('active')!
  expect(deadline).toBeGreaterThan(now)
  expect(pendingDeadlines(jobs, [still], first, deadline + 1)).toEqual(first)
  expect(pendingDeadlines([], [still], first, deadline + 1).size).toBe(0)
})

it('leaves stale jobs quiet but follows a later explicit retry or review decision', async () => {
  hostedBuild(true)
  const { pendingDeadlines } = await import('./hosted-progress')
  const old = job('old')
  const now = Date.parse(old.created_at) + 3_600_000
  const onLoad = pendingDeadlines([old], [still], undefined, now)
  expect(onLoad.get(old.id)).toBeLessThan(now)
  const resumed = pendingDeadlines(
    [old, job('retry'), job('decision', { stage: 'embedding' })],
    [still],
    onLoad,
    now,
  )
  expect(resumed.get(old.id)).toBeLessThan(now)
  expect(resumed.get('retry')).toBeGreaterThan(now)
  expect(resumed.get('decision')).toBeGreaterThan(now)
})

it('resumes polling a stale job once after the owner requests delivery', async () => {
  hostedBuild(true)
  const { pendingDeadlines } = await import('./hosted-progress')
  const jobs = [job('stalled', { state: 'running', redeliverable: true }), job('other')]
  const now = Date.parse(jobs[0].created_at) + 3_600_000
  const before = pendingDeadlines(jobs, [still], undefined, now)
  const retries = [{ jobId: 'stalled', submittedAt: now }]
  const resumed = pendingDeadlines(jobs, [still], before, now, retries)
  expect(resumed.get('stalled')).toBeGreaterThan(now)
  expect(resumed.get('other')).toEqual(before.get('other'))
  expect(pendingDeadlines(jobs, [still], resumed, now + 10000, retries)).toEqual(resumed)
  const held = job('stalled', { state: 'held' })
  expect(pendingDeadlines([held], [still], resumed, now + 20000, retries).size).toBe(0)
})

it('offers manual confirmation for one still in the inspector, never a set or collection', async () => {
  hostedBuild(true)
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { I18nProvider } = await import('../../components/shell/i18n-provider')
  const { StartAnalysis } = await import('../../components/queue/start-analysis')
  const { countAnalysis } = await import('./analysis-counts')
  function controls(type: 'sticker' | 'set' | 'collection', item = still) {
    const button = createElement(StartAnalysis, {
      scope: { type, id: item.id },
      sticker: item,
      name: item.id,
      counts: countAnalysis([item], new Map()),
    })
    return renderToStaticMarkup(createElement(I18nProvider, { children: button }))
  }
  expect(controls('sticker')).toContain('aria-haspopup="dialog"')
  expect(controls('sticker', { ...still, active_revision: 'version' })).toContain(
    'aria-haspopup="dialog"',
  )
  expect(controls('sticker', moving)).toBe('')
  expect(controls('set')).toBe('')
  expect(controls('collection')).toBe('')
})

it('separates delivery recovery from ordinary retries and leaves held jobs alone', async () => {
  hostedBuild(true)
  vi.stubGlobal('navigator', { languages: ['en'] })
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
  const { I18nProvider } = await import('../../components/shell/i18n-provider')
  const { JobActions } = await import('../../components/queue/job-actions')
  const { useRetryJob } = await import('../../hooks/queue/use-jobs')
  const client = new QueryClient()
  function controls(item: ReturnType<typeof job>, sticker = still) {
    function Actions() {
      return createElement(JobActions, { job: item, sticker, retry: useRetryJob() })
    }
    const content = createElement(I18nProvider, { children: createElement(Actions) })
    return renderToStaticMarkup(createElement(QueryClientProvider, { client }, content))
  }
  const stalled = job('stalled', { redeliverable: true })
  expect(controls(stalled)).toContain('Resume delivery')
  expect(controls({ ...stalled, state: 'running' })).toContain('Check stalled job')
  expect(controls({ ...stalled, state: 'held' })).toBe('')
  expect(controls(stalled, moving)).toBe('')
  expect(controls(stalled, { ...still, telegramBacked: false })).toBe('')
  expect(controls(job('active'))).toBe('')
  expect(controls(job('failed', { state: 'failed' }))).toContain('Retry')
  expect(controls(job('paused', { state: 'paused' }))).toContain('Retry')
})
