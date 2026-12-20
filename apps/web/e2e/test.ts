import { expect, test as base, type Page } from '@playwright/test'
import { syncFeed } from './sync'

export const api = 'http://127.0.0.1:5174/api'

// Every test fails on uncaught page errors and on console errors other than HTTP failures
// the test provokes on purpose (the browser logs those as "Failed to load resource").
export const test = base.extend<{ consoleErrors: string[] }>({
  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = []
      page.on('pageerror', (error) => errors.push(error.message))
      page.on('console', (message) => {
        if (message.type() === 'error' && !message.text().startsWith('Failed to load resource'))
          errors.push(message.text())
      })
      await use(errors)
      expect(errors).toEqual([])
    },
    { auto: true },
  ],
})

export { expect }

export async function mockSync<T extends { id: string }>(
  page: Page,
  resource: 'jobs' | 'stickers',
  rows: T[],
) {
  const read = syncFeed(rows)
  await page.route(`${api}/${resource}/sync`, (route) =>
    route.fulfill({ json: read(route.request().postDataJSON().cursor) }),
  )
}

export async function seedCatalog(
  page: Page,
  name: 'cats' | 'penguin' | 'motion' | 'trouble' | 'budget',
) {
  const response = await page.request.post(`${api}/__test/catalog/${name}`)
  expect(response.ok()).toBe(true)
}

type Job = { state: string; sticker_id: string }

// Wait until no job is queued or running, then return the job list.
export async function settle(page: Page) {
  let jobs: Job[] = []
  await expect
    .poll(
      async () => {
        jobs = await (await page.request.get(`${api}/jobs`)).json()
        return jobs.some((job) => job.state === 'queued' || job.state === 'running')
      },
      { timeout: 45_000 },
    )
    .toBe(false)
  return jobs
}

type Review = { reviewId: string; baseRevisionId: string; decision: string | null }

// Decides every proposal still waiting for review through the API, as an admin would one at a
// time in the review sheet. Returns how many were waiting.
export async function decideReviews(page: Page, action: 'keep' | 'accept') {
  const jobs: Job[] = await (await page.request.get(`${api}/jobs`)).json()
  const waiting = jobs.filter((job) => job.state === 'review')
  for (const job of waiting) {
    const reviews: Review[] = await (
      await page.request.post(`${api}/stickers/reviews`, { data: { id: job.sticker_id } })
    ).json()
    const review = reviews.find((item) => item.decision === null)!
    const response = await page.request.post(`${api}/stickers/reviews/decide`, {
      data: {
        stickerId: job.sticker_id,
        baseRevisionId: review.baseRevisionId,
        reviewId: review.reviewId,
        action,
      },
    })
    expect(response.ok()).toBe(true)
  }
  return waiting.length
}

export async function stickers(page: Page) {
  return (await (await page.request.get(`${api}/stickers`)).json()) as {
    id: string
    digest: string
    format: string
    active_revision: string | null
    manual_tags: string[]
  }[]
}
