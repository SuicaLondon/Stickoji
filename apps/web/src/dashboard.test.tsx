import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { keys } from './api/query-keys'
import type { Page } from './hooks/app/use-route'
import { job, sticker } from './testing/fixtures'
import type { Job } from './types/api'

// Supply the browser's route and viewport when rendering the hosted builds without a DOM.
vi.mock(import('./hooks/app/use-route'), async (original) => ({
  ...(await original()),
  useRoute: vi.fn(),
}))
vi.mock('./hooks/app/use-media-query', () => ({ useMediaQuery: () => false, drawerQuery: '' }))

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.resetModules()
})

async function dashboard(
  role: 'owner' | 'admin',
  {
    production = true,
    analysis = true,
    encryptionReady = true,
    environmentActive = true,
    locale = 'en',
    jobs = [] as Job[],
  } = {},
) {
  vi.stubEnv('MODE', 'preview')
  vi.stubEnv('VITE_CATALOG_EDITS', String(production))
  vi.stubEnv('VITE_DASHBOARD_MEDIA', String(production))
  vi.stubEnv('VITE_STICKER_ANALYSIS', String(analysis))
  vi.stubGlobal('navigator', { languages: [locale] })
  const { App } = await import('./app')
  const { I18nProvider } = await import('./components/shell/i18n-provider')
  const { useRoute } = await import('./hooks/app/use-route')
  const client = new QueryClient()
  client.setQueryData(keys.session, { mode: 'telegram', account: { userId: '42', role } })
  client.setQueryData(keys.openAIKeys, { items: [], environmentActive, encryptionReady })
  client.setQueryData(keys.settings, { budget: 100, toolLimit: 5, dailySearchLimit: 3 })
  client.setQueryData(keys.usage, {
    daily: [],
    monthly: [],
    held: [{ id: 'a', operation: 'query', reserved: 10, created_at: '2026-12-01T00:00:00Z' }],
  })
  client.setQueryData(keys.stickers, {
    cursor: 'initial',
    items: [
      sticker('one', { format: 'webp', telegramBacked: true, active_revision: 'v1' }),
      sticker('local', { active_revision: 'v1' }),
    ],
  })
  client.setQueryData(keys.jobs, { cursor: 'initial', items: jobs })
  return (page: Page, query = '') => {
    vi.mocked(useRoute).mockReturnValue({
      page,
      params: new URLSearchParams(query),
      navigate: vi.fn(),
    })
    return renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <I18nProvider>
          <App />
        </I18nProvider>
      </QueryClientProvider>,
    )
  }
}

it('lets production owners manage spending even with paid tools switched off', async () => {
  const render = await dashboard('owner', { analysis: false })
  expect(render('management', 'tab=keys')).toContain('Add key')
  const usage = render('usage')
  expect(usage).toContain('Record cost')
  expect(usage).toContain('>Save<')
  expect(render('search')).not.toContain('Compare all four')
  expect(render('characters', 'character=new')).not.toContain('Draft with AI')
})

it.each([
  ['en', 'retry paused jobs in the analysis queue'],
  ['zh-TW', '到分析佇列重試已暫停的工作'],
])('guides owners to retry paused jobs after enabling a key in %s', async (locale, hint) => {
  const render = await dashboard('owner', { environmentActive: false, locale })
  expect(render('management', 'tab=keys')).toContain(hint)
})

it('requires server encryption for key edits and limits corrections to eligible stickers', async () => {
  const render = await dashboard('owner', { encryptionReady: false })
  const keys = render('management', 'tab=keys')
  expect(keys).toContain('OPENAI_KEY_ENCRYPTION_KEY')
  expect(keys).not.toContain('Add key')
  expect(render('characters', 'character=new')).toContain('Draft with AI')
  expect(render('library', 'sticker=one')).toContain('Correct analysis')
  expect(render('library', 'sticker=local')).not.toContain('Correct analysis')
})

it.each([
  ['en', 'Search descriptions', 'Compare all four (paid)', 'Run (paid)'],
  ['zh-TW', '搜尋描述', '比較四種方式（付費）', '執行（付費）'],
])(
  'keeps Enter free and labels paid searches for production owners in %s',
  async (locale, free, compare, paid) => {
    const render = await dashboard('owner', { locale })
    const search = render('search')
    const buttons = search.match(/<button\b.*?<\/button>/g) ?? []
    const submit = buttons.filter((button) => button.includes('type="submit"'))
    expect(submit).toHaveLength(1)
    expect(submit[0]).toContain(free)
    expect(buttons.find((button) => button.includes(compare))).toContain('type="button"')
    expect(buttons.filter((button) => button.includes(paid))).toHaveLength(2)
  },
)

it('keeps owner pages and paid search and drafts private from production admins', async () => {
  const render = await dashboard('admin')
  expect(render('management', 'tab=keys')).toContain('Sticker library')
  expect(render('usage')).toContain('Sticker library')
  expect(render('search')).not.toMatch(/#\/(management|usage)|Compare all four|>Vector<|>Agent</)
  expect(render('characters', 'character=new')).not.toContain('Draft with AI')
})

// The worker has disappeared. Checking this job holds its charge without sending anything.
const lost = job('lost', { sticker_id: 'local', state: 'running', redeliverable: true })

it('lets admins check a stalled job after its sticker lost the Telegram file', async () => {
  const render = await dashboard('admin', { jobs: [lost] })
  expect(render('queue')).toContain('Check stalled job')
  expect(render('library', 'sticker=local')).toContain('Check stalled job')
})

it('keeps preview owners read-only even when analysis and encryption are configured', async () => {
  const render = await dashboard('owner', { production: false, jobs: [lost] })
  expect(render('queue')).not.toContain('Check stalled job')
  expect(render('management', 'tab=keys')).not.toContain('Add key')
  const usage = render('usage')
  expect(usage).toContain('Spending controls')
  expect(usage).not.toMatch(/>Save<|Record cost/)
  expect(render('search')).not.toContain('Compare all four')
  expect(render('library', 'sticker=one')).not.toContain('Correct analysis')
})
