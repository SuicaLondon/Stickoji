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
const tgs = sticker('s2', { format: 'tgs', moving: true, telegramBacked: true })
const singleFrame = sticker('single-frame', { format: 'tgs', moving: false, telegramBacked: true })
const localTgs = { ...tgs, id: 'local', telegramBacked: false }
const video = sticker('video', { format: 'webm', moving: true, telegramBacked: true })

it('keeps hosted analysis off unless the production build opts in', async () => {
  hostedBuild(false)
  const { canAnalyzeSticker } = await import('../../dashboard')
  expect(canAnalyzeSticker(still)).toBe(false)
  expect(canAnalyzeSticker(video)).toBe(false)
  expect(canAnalyzeSticker(tgs)).toBe(false)
})

it('permits Telegram static WebP, moving WebM and still or animated TGS in production', async () => {
  hostedBuild(true)
  const { canAnalyzeSticker } = await import('../../dashboard')
  expect(canAnalyzeSticker(still)).toBe(true)
  expect(canAnalyzeSticker(video)).toBe(true)
  expect(canAnalyzeSticker({ ...video, telegramBacked: false })).toBe(false)
  expect(canAnalyzeSticker({ ...video, moving: false })).toBe(false)
  expect(canAnalyzeSticker({ ...still, moving: true })).toBe(false)
  expect(canAnalyzeSticker(tgs)).toBe(true)
  expect(canAnalyzeSticker(singleFrame)).toBe(true)
  expect(canAnalyzeSticker(localTgs)).toBe(false)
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
    job('tgs', { sticker_id: tgs.id }),
    job('local', { sticker_id: localTgs.id }),
    job('video', { sticker_id: video.id }),
    job('completed', { state: 'completed' }),
    job('review', { state: 'review' }),
    job('paused', { state: 'paused' }),
    job('failed', { state: 'failed' }),
    job('held', { state: 'held' }),
  ]
  const now = Date.parse(jobs[0].created_at)
  const items = [still, tgs, localTgs, video]
  const first = pendingDeadlines(jobs, items, undefined, now)
  expect([...first.keys()]).toEqual(['active', 'tgs', 'video'])
  const deadline = first.get('active')!
  expect(deadline).toBeGreaterThan(now)
  expect(pendingDeadlines(jobs, items, first, deadline + 1)).toEqual(first)
  expect(pendingDeadlines([], items, first, deadline + 1).size).toBe(0)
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

it('follows long batches while jobs finish, then stops after five quiet minutes', async () => {
  hostedBuild(true)
  const { pendingDeadlines } = await import('./hosted-progress')
  const jobs = [job('first'), job('next'), job('last')]
  const now = Date.parse(jobs[0].created_at)
  const minute = 60_000
  const first = pendingDeadlines(jobs, [still], undefined, now)
  jobs[0].state = 'completed'
  const next = pendingDeadlines(jobs, [still], first, now + 4 * minute)
  expect(next.get('last')).toBe(now + 9 * minute)
  jobs[1].state = 'review'
  const last = pendingDeadlines(jobs, [still], next, now + 8 * minute)
  expect([...last]).toEqual([['last', now + 13 * minute]])
  expect(pendingDeadlines(jobs, [still], last, now + 14 * minute)).toEqual(last)
})

it('resumes a running batch on load without extending the window on every poll', async () => {
  hostedBuild(true)
  const { pendingDeadlines } = await import('./hosted-progress')
  const jobs = [job('worker', { state: 'running' }), job('waiting')]
  const now = Date.parse(jobs[0].created_at) + 3_600_000
  const active = pendingDeadlines(jobs, [still], undefined, now)
  expect(active.get('waiting')).toBeGreaterThan(now)
  expect(pendingDeadlines(jobs, [still], active, now + 30_000)).toEqual(active)
  // An import can move the file meanwhile. The page still has to notice when the worker is gone.
  const moved = { ...still, telegramBacked: false }
  const running = pendingDeadlines(jobs, [moved], undefined, now)
  expect([...running]).toEqual([['worker', now + 5 * 60_000]])
  jobs[0].redeliverable = true
  const stalled = pendingDeadlines(jobs, [still], undefined, now)
  expect(stalled.get('waiting')).toBeLessThan(now)
})

async function hostedActions(enabled: boolean, language = 'en') {
  hostedBuild(enabled)
  vi.stubGlobal('navigator', { languages: [language] })
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { I18nProvider } = await import('../../components/shell/i18n-provider')
  const { StartAnalysis } = await import('../../components/queue/start-analysis')
  const { countAnalysis } = await import('./analysis-counts')
  return function controls(type: 'sticker' | 'set' | 'collection', items = [still]) {
    const button = createElement(StartAnalysis, {
      scope: { type, id: 'selection' },
      ...(type === 'sticker' && { sticker: items[0] }),
      name: 'selection',
      counts: countAnalysis(items, new Map()),
    })
    return renderToStaticMarkup(createElement(I18nProvider, { children: button }))
  }
}

it('keeps all analysis actions out of preview builds', async () => {
  const controls = await hostedActions(false)
  expect(controls('sticker')).toBe('')
  expect(controls('set')).toBe('')
  expect(controls('collection')).toBe('')
  expect(controls('set', [still, video, tgs])).toBe('')
})

it('offers separate confirmation for new and previously analyzed WebM and TGS stickers at every scope', async () => {
  const controls = await hostedActions(true)
  for (const scope of ['sticker', 'set', 'collection'] as const) {
    for (const item of [video, tgs, singleFrame]) {
      const start = controls(scope, [item])
      expect(start).toContain('Start analysis')
      expect(start).toContain('aria-haspopup="dialog"')
      expect(start).not.toContain('aria-disabled="true"')
      expect(controls(scope, [{ ...item, active_revision: 'v' }])).toContain('Reanalyze')
    }
  }
})

it('offers separate confirmation for new and previously analyzed stills in mixed batches', async () => {
  const controls = await hostedActions(true)
  const done = { ...still, id: 's3', active_revision: 'version' }
  expect(controls('sticker')).toContain('aria-haspopup="dialog"')
  expect(controls('sticker', [done])).toContain('Reanalyze')
  for (const scope of ['set', 'collection'] as const) {
    const both = controls(scope, [still, tgs, done])
    expect(both).toContain('Start analysis')
    expect(both).toContain('Reanalyze')
    expect(controls(scope, [done, localTgs])).not.toContain('Start analysis')
    expect(controls(scope, [still, { ...localTgs, active_revision: 'v' }])).not.toContain(
      'Reanalyze',
    )
    expect(controls(scope, [localTgs])).toContain('Online analysis requires Telegram stickers')
    expect(controls(scope, [localTgs])).toContain('aria-disabled="true"')
    expect(controls(scope, [localTgs])).not.toContain('aria-haspopup')
  }
  expect(controls('sticker', [localTgs])).toContain('no linked Telegram file')
})

it('explains why unsupported stickers cannot be analyzed in Traditional Chinese', async () => {
  const controls = await hostedActions(true, 'zh-TW')
  const { zhTW } = await import('../../locales/zh-TW')
  expect(controls('sticker', [localTgs])).toContain(zhTW.analysisBatch.missingTelegramFile)
  expect(controls('set', [tgs])).not.toContain(zhTW.analysisBatch.supportedFormats)
  expect(controls('set', [sticker('legacy')])).toContain(zhTW.analysisBatch.supportedFormats)
})

it('shows cost and sampling details without an unsupported-format warning on eligible previews', async () => {
  hostedBuild(true)
  vi.stubGlobal('navigator', { languages: ['en'] })
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
  const { keys } = await import('../../api/query-keys')
  const { I18nProvider } = await import('../../components/shell/i18n-provider')
  const { AnalysisDialog } = await import('../../components/queue/analysis-dialog')
  const { en } = await import('../../locales/en')
  const client = new QueryClient()
  const m = en.analysisBatch
  for (const [type, moving, detail] of [
    ['sticker', true, m.animationFrames],
    ['sticker', false, m.stillFrame],
    ['set', undefined, m.batchFrames],
    ['collection', undefined, m.batchFrames],
  ] as const) {
    const scope = { type, id: 'selection' }
    client.setQueryData([...keys.analysisPreview, scope], {
      stickerIds: [tgs.id],
      estimatedMicros: 5000,
    })
    const dialog = createElement(AnalysisDialog, {
      scope,
      name: 'selection',
      moving,
      onQueued: vi.fn(),
      onClose: vi.fn(),
    })
    const content = createElement(I18nProvider, { children: dialog })
    const html = renderToStaticMarkup(createElement(QueryClientProvider, { client }, content))
    expect(html).toContain(
      '1 sticker will join the analysis queue. Estimated cost up to $0.005000.',
    )
    expect(html).toContain(detail)
    expect(html).toContain(m.confirm)
    expect(html).not.toContain(m.supportedFormats)
  }
})

it('counts TGS in online selections but skips legacy files and open jobs', async () => {
  hostedBuild(true)
  const { countAnalysis } = await import('./analysis-counts')
  const items = [
    still,
    video,
    tgs,
    sticker('legacy'),
    { ...still, id: 'done', active_revision: 'v' },
    { ...still, id: 'pending', active_revision: 'v' },
    { ...still, id: 'failed' },
  ]
  const counts = countAnalysis(
    items,
    new Map([
      ['pending', job('proposal', { state: 'review' })],
      ['failed', job('attempt', { state: 'failed' })],
    ]),
  )
  expect(counts).toMatchObject({
    total: 7,
    analyzed: 2,
    ready: 4,
    failed: 1,
    hosted: { supported: 6, ready: 3, analyzed: 1 },
  })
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
  const { AccountContext } = await import('../../hooks/app/use-access')
  const admin = {
    userId: '42',
    role: 'admin' as const,
    signOut: vi.fn(),
    signingOut: false,
    failed: false,
  }
  const client = new QueryClient()
  function controls(item: ReturnType<typeof job>, sticker = still) {
    function Actions() {
      return createElement(JobActions, { job: item, sticker, retry: useRetryJob() })
    }
    const content = createElement(I18nProvider, {
      children: createElement(AccountContext.Provider, { value: admin }, createElement(Actions)),
    })
    return renderToStaticMarkup(createElement(QueryClientProvider, { client }, content))
  }
  const stalled = job('stalled', { redeliverable: true })
  expect(controls(stalled)).toContain('Resume delivery')
  expect(controls({ ...stalled, state: 'running' })).toContain('Check stalled job')
  expect(controls({ ...stalled, state: 'held' })).toBe('')
  expect(controls(stalled, localTgs)).toBe('')
  expect(controls(stalled, tgs)).toContain('Resume delivery')
  expect(controls(job('failed', { state: 'failed' }), tgs)).toContain('Retry')
  expect(controls(stalled, video)).toContain('Resume delivery')
  expect(controls(job('failed', { state: 'failed' }), video)).toContain('Retry')
  expect(controls(stalled, { ...still, telegramBacked: false })).toBe('')
  expect(controls({ ...stalled, state: 'running' }, localTgs)).toContain('Check stalled job')
  expect(controls(job('failed', { state: 'failed' }), localTgs)).toBe('')
  expect(controls(job('active'))).toBe('')
  expect(controls(job('failed', { state: 'failed' }))).toContain('Retry')
  expect(controls(job('paused', { state: 'paused' }))).toContain('Retry')
})
