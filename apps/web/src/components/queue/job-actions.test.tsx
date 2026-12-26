import type { ComponentProps, ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { job, sticker } from '../../testing/fixtures'

// A static render has no clicks, so press the button as it renders: twice, and again a moment later.
// Keys and screen readers send no click count.
const press = { detail: 0 }
vi.mock('../ui/button', () => ({
  Button({ onClick, children }: { onClick: (event: object) => void; children: ReactNode }) {
    onClick(press)
    onClick(press)
    vi.advanceTimersByTime(500)
    onClick(press)
    return <button>{children}</button>
  },
}))

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.resetModules()
})

const lost = { state: 'running', redeliverable: true } as const
const backed = sticker('s1', { format: 'webp', telegramBacked: true })

// Only the online dashboard offers every action, and its settings are read as the modules load.
async function load(locale: string) {
  vi.stubEnv('MODE', 'preview')
  vi.stubEnv('VITE_CATALOG_EDITS', 'true')
  vi.stubEnv('VITE_DASHBOARD_MEDIA', 'true')
  vi.stubEnv('VITE_STICKER_ANALYSIS', 'true')
  vi.stubGlobal('navigator', { languages: [locale] })
  const { AccountContext } = await import('../../hooks/app/use-access')
  const { I18nProvider } = await import('../shell/i18n-provider')
  const { JobActions } = await import('./job-actions')
  vi.useFakeTimers()
  const render = (row: ReactNode) =>
    renderToStaticMarkup(
      <AccountContext.Provider value={null}>
        <I18nProvider>{row}</I18nProvider>
      </AccountContext.Provider>,
    )
  return { JobActions, render }
}

it.each([
  ['en', 'Check stalled job', 'check', lost],
  ['en', 'Resume delivery', 'resume', { state: 'queued', redeliverable: true }],
  ['en', 'Retry', 'retry', { state: 'failed' }],
  ['zh-TW', '檢查停滯的工作', 'check', lost],
] as const)(
  'requests the action its button names in %s, once for a double press: %s',
  async (locale, label, action, fields) => {
    const { JobActions, render } = await load(locale)
    const mutate = vi.fn(() => {
      retry.submittedAt = Date.now()
    })
    const retry = { isPending: false, variables: undefined, submittedAt: 0, mutate }
    const html = render(<JobActions job={job('stopped', fields)} sticker={backed} retry={retry} />)
    expect(html).toContain(label + '</button>')
    const request = { id: 'stopped', action }
    expect(mutate.mock.calls).toEqual([[request], [request]])
  },
)

it('gives each action its own button, so a press on one never ends on another', async () => {
  const { JobActions, render } = await load('en')
  const keys: unknown[] = []
  function Row(props: ComponentProps<typeof JobActions>) {
    const button = JobActions(props)
    keys.push(button?.key)
    return button
  }
  const retry = { isPending: false, variables: undefined, submittedAt: 0, mutate: vi.fn() }
  for (const fields of [lost, { state: 'failed' }] as const)
    render(<Row job={job('stopped', fields)} sticker={backed} retry={retry} />)
  expect(new Set(keys).size).toBe(2)
})
