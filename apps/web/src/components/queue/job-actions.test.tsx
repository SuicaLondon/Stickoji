import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { job, sticker } from '../../testing/fixtures'

// A static render has no clicks, so press the button as it renders.
vi.mock('../ui/button', () => ({
  Button({ onClick, children }: { onClick: () => void; children: ReactNode }) {
    onClick()
    return <button>{children}</button>
  },
}))

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.resetModules()
})

const lost = { state: 'running', redeliverable: true } as const

it.each([
  ['en', 'Check stalled job', 'check', lost],
  ['en', 'Resume delivery', 'resume', { state: 'queued', redeliverable: true }],
  ['en', 'Retry', 'retry', { state: 'failed' }],
  ['zh-TW', '檢查停滯的工作', 'check', lost],
] as const)(
  'requests the action its button names in %s: %s',
  async (locale, label, action, fields) => {
    vi.stubEnv('MODE', 'preview')
    vi.stubEnv('VITE_CATALOG_EDITS', 'true')
    vi.stubEnv('VITE_DASHBOARD_MEDIA', 'true')
    vi.stubEnv('VITE_STICKER_ANALYSIS', 'true')
    vi.stubGlobal('navigator', { languages: [locale] })
    const { AccountContext } = await import('../../hooks/app/use-access')
    const { I18nProvider } = await import('../shell/i18n-provider')
    const { JobActions } = await import('./job-actions')
    const mutate = vi.fn()
    const html = renderToStaticMarkup(
      <AccountContext.Provider value={null}>
        <I18nProvider>
          <JobActions
            job={job('stopped', fields)}
            sticker={sticker('s1', { format: 'webp', telegramBacked: true })}
            retry={{ isPending: false, variables: undefined, mutate }}
          />
        </I18nProvider>
      </AccountContext.Provider>,
    )
    expect(html).toContain(label + '</button>')
    expect(mutate).toHaveBeenCalledExactlyOnceWith({ id: 'stopped', action })
  },
)
