import { afterEach, expect, it, vi } from 'vitest'
import { job, sticker } from '../../testing/fixtures'
import { jobStates } from './jobs'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

const still = sticker('s1', { format: 'webp', telegramBacked: true })
const moved = { ...still, telegramBacked: false }

// The action each state offers, for a job the API reports as stalled and one it does not.
async function offered(item: typeof still | undefined) {
  const { jobAction } = await import('./job-action')
  const actions = (redeliverable: boolean) =>
    Object.fromEntries(
      jobStates.flatMap((state) => {
        const action = jobAction(job('j', { state, redeliverable }), item)
        if (action === undefined) return []
        return [[state, action]]
      }),
    )
  return { stalled: actions(true), other: actions(false) }
}

function hostedBuild(analysis: boolean) {
  vi.stubEnv('MODE', 'preview')
  vi.stubEnv('VITE_CATALOG_EDITS', 'true')
  vi.stubEnv('VITE_DASHBOARD_MEDIA', 'true')
  vi.stubEnv('VITE_STICKER_ANALYSIS', String(analysis))
}

const retries = { paused: 'retry', failed: 'retry' }

it('separates checking a lost attempt and resuming a delivery from a paid retry', async () => {
  hostedBuild(true)
  expect(await offered(still)).toEqual({
    stalled: { ...retries, queued: 'resume', running: 'check' },
    other: retries,
  })
})

it('still offers the check, which sends nothing, once the Telegram file is gone', async () => {
  hostedBuild(true)
  for (const item of [moved, undefined])
    expect(await offered(item)).toEqual({ stalled: { running: 'check' }, other: {} })
})

it('offers only retries locally and nothing without hosted analysis', async () => {
  expect(await offered(moved)).toEqual({ stalled: retries, other: retries })
  vi.resetModules()
  hostedBuild(false)
  expect(await offered(still)).toEqual({ stalled: {}, other: {} })
})
