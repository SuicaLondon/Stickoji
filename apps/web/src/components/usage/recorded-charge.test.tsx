import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { I18nProvider } from '../shell/i18n-provider'
import { RecordedCharge } from './recorded-charge'

const mutate = vi.hoisted(() => vi.fn())
vi.mock('../../hooks/queue/use-jobs', () => ({ useRetryJob: () => ({ mutate }) }))
// A static render has no clicks, so press each button as it renders, and again a moment later.
vi.mock('../ui/button', () => ({
  Button({ onClick, children }: { onClick: () => void; children: ReactNode }) {
    onClick()
    vi.advanceTimersByTime(500)
    onClick()
    return <button>{children}</button>
  },
}))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('does not retry the job for a double press on Record cost', () => {
  vi.stubGlobal('navigator', { languages: ['en'] })
  vi.useFakeTimers()
  const html = renderToStaticMarkup(
    <I18nProvider>
      <RecordedCharge retryJobId="j" cost={50} onDismiss={vi.fn()} />
    </I18nProvider>,
  )
  expect(html).toContain('Retry job')
  expect(mutate).toHaveBeenCalledOnce()
})
