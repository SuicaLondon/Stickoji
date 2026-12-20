import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { jobsQuery } from '../../api/sync'
import { AccountContext } from '../../hooks/app/use-access'
import { job } from '../../testing/fixtures'
import { I18nProvider } from '../shell/i18n-provider'
import { HeldChargeCard } from './held-charge-card'

afterEach(() => {
  vi.unstubAllGlobals()
})

it('hides retry for a recorded charge until a failed job refresh recovers', async () => {
  vi.stubGlobal('navigator', { languages: ['en'] })
  const fetch = vi.fn<typeof globalThis.fetch>()
  vi.stubGlobal('fetch', fetch)
  const client = new QueryClient()
  const failed = job('j', { state: 'failed', attempt_id: 'a' })
  const charge = {
    id: 'a',
    job_id: failed.id,
    keyId: null,
    operation: 'analysis',
    created_at: failed.created_at,
    reserved: 100,
  }
  const render = () =>
    renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <AccountContext.Provider value={null}>
          <I18nProvider>
            <HeldChargeCard
              row={{ charge, recorded: 50 }}
              onRecorded={vi.fn()}
              onDismiss={vi.fn()}
            />
          </I18nProvider>
        </AccountContext.Provider>
      </QueryClientProvider>,
    )

  client.setQueryData(jobsQuery.queryKey, { cursor: '1', items: [failed] })
  expect(render()).toContain('Retry job')
  fetch.mockResolvedValueOnce(Response.json({ error: 'Down.' }, { status: 503 }))
  await expect(client.fetchQuery(jobsQuery)).rejects.toMatchObject({ status: 503 })
  expect(render()).not.toContain('Retry job')

  fetch.mockResolvedValueOnce(Response.json({ cursor: '2', reset: false, items: [] }))
  await client.fetchQuery(jobsQuery)
  expect(render()).toContain('Retry job')
})
