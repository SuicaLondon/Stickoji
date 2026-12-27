import { job } from '../src/testing/fixtures'
import { api, expect, mockSync, seedCatalog, settle, test } from './test'

test('the dashboard and queue stop polling when idle', async ({ page }) => {
  await page.clock.install()
  let reads = 0
  page.on('request', (request) => {
    if (request.url() === `${api}/jobs` || request.url() === `${api}/jobs/sync`) reads++
  })
  const stream = page.waitForResponse('**/api/jobs/events')
  await page.goto('/#/queue')
  expect((await stream).ok()).toBe(true)
  // Allow the stream's initial refresh, then advance past both former polling intervals.
  await page.clock.runFor(1000)
  const initial = reads
  expect(initial).toBeGreaterThan(0)
  await page.clock.runFor(16_000)
  expect(reads).toBe(initial)
})

test('external jobs appear without reloading and support retry and reconciliation', async ({
  page,
}) => {
  await page.goto('/#/queue')
  await expect(page.getByRole('button', { name: 'Held 0', exact: true })).toBeVisible()
  await seedCatalog(page, 'trouble')
  await expect(page.getByText('Held jobs: 1', { exact: false })).toBeVisible({ timeout: 4500 })
  await page.getByRole('button', { name: /Failed 1/ }).click()
  const failed = page.getByRole('row').filter({ hasText: 'Provider request or validation failed.' })
  await expect(failed).toHaveCount(1)

  // Retry disables itself while the request is in flight, so it cannot be sent twice.
  const retry = failed.getByRole('button', { name: 'Retry' })
  await retry.click()
  await settle(page)
  await expect(page.getByRole('button', { name: /Failed 1/ })).toBeVisible()

  // The held banner leads to the charge, which leads the usage page.
  await page.getByRole('link', { name: 'Record the cost' }).click()
  await expect(page).toHaveURL(/#\/usage$/)
  const held = page.getByRole('region', { name: 'Held charges' })
  const charge = held.getByRole('article')
  await expect(charge).toHaveCount(1)
  await expect(charge.getByRole('heading')).toContainText('Analysis')
  await expect(charge).toContainText('UTC')

  // A held cost is recorded only with an explicit confirmation.
  const record = charge.getByRole('button', { name: 'Record cost' })
  await charge.getByLabel('Verified cost (USD)').fill('0.0042')
  await expect(record).toBeDisabled()
  await charge.getByLabel('I verified this amount in provider billing').check()
  await record.click()
  // The card stays with its next step, since the job now waits for a manual retry.
  await expect(charge).toContainText('Cost recorded at $0.004200.')
  // Pressing Enter once more must not start it.
  await expect(charge.getByRole('button', { name: 'Retry job' })).toBeVisible()
  await expect(charge.getByRole('button', { name: 'Done' })).toBeFocused()
  await charge.getByRole('button', { name: 'Done' }).click()
  await expect(held.getByText('No held charges.')).toBeVisible()
  await expect(held.getByRole('heading', { name: 'Held charges' })).toBeFocused()
  await page.goto('/#/queue')
  await expect(page.getByText('Held jobs', { exact: false })).toHaveCount(0)
  await page.getByRole('button', { name: /Failed 2/ }).click()
  await expect(page.getByRole('row').filter({ hasText: 'Charge reconciled.' })).toHaveCount(1)
})

test('an exhausted shared AI budget pauses analysis until it is raised', async ({ page }) => {
  await page.goto('/#/usage')
  const budget = page.getByLabel('Monthly AI budget (USD)')
  await expect(page.getByText(/Keyword search still works at zero/)).toBeVisible()
  const original = await budget.inputValue()
  await budget.fill('0')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Settings saved')).toBeVisible()

  await seedCatalog(page, 'budget')
  await expect
    .poll(async () => {
      const jobs: { state: string }[] = await (await page.request.get(`${api}/jobs`)).json()
      return jobs.filter((job) => job.state === 'paused').length
    })
    .toBe(1)
  await page.goto('/#/queue')
  await expect(page.getByText('Paused jobs: 1', { exact: false })).toBeVisible()
  await page.getByRole('link', { name: 'Open settings' }).first().click()

  await page.getByLabel('Monthly AI budget (USD)').fill(original)
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Settings saved')).toBeVisible()
  // Raising the budget makes paused jobs claimable again; the worker picks them up.
  await expect
    .poll(async () => (await settle(page)).filter((job) => job.state === 'paused').length)
    .toBe(0)
  await page.goto('/#/queue')
  await expect(page.getByText('Paused jobs', { exact: false })).toHaveCount(0)
})

test('usage separates unknown values from zero and labels estimates', async ({ page }) => {
  await page.goto('/#/usage')
  await expect(page.getByText('All costs here are estimates', { exact: false })).toBeVisible()
  const monthly = page.getByRole('table', { name: 'Monthly (UTC)' })
  await expect(monthly.getByRole('row').filter({ hasText: 'Analysis' }).first()).toBeVisible()
  await expect(monthly.getByRole('row').filter({ hasText: 'Agent' }).first()).toBeVisible()
  const daily = page.getByRole('table', { name: 'Daily (UTC)' })
  await expect(daily.getByRole('row').filter({ hasText: 'Query embedding' }).first()).toBeVisible()
  // The simulated outage returned no usage, so those calls show Unknown, not zero.
  await expect(monthly.getByRole('row').filter({ hasText: 'Unknown' }).first()).toBeVisible()
})

test('a stale tool limit edit preserves a budget disabled in another tab', async ({ page }) => {
  await page.goto('/#/usage')
  const budget = page.getByLabel('Monthly AI budget (USD)')
  const limit = page.getByLabel('Agent tool calls per turn')
  const original = await (await page.request.get(`${api}/settings`)).json()
  const originalBudget = String(original.budget / 1_000_000)
  await expect(budget).toHaveValue(originalBudget)
  const save = page.getByRole('button', { name: 'Save' })
  await expect(save).toBeDisabled()
  await limit.fill('4')

  // Change the server state without refreshing this tab's settings query.
  try {
    const response = await page.request.post(`${api}/settings`, { data: { budget: 0 } })
    expect(response.ok()).toBe(true)
    await expect(budget).toHaveValue(originalBudget)
    const request = page.waitForRequest(
      (req) => req.url() === `${api}/settings` && req.method() === 'POST',
    )
    await save.click()
    expect((await request).postDataJSON()).toEqual({ toolLimit: 4 })
    await expect(page.getByText('Settings saved')).toBeVisible()
    await expect(budget).toHaveValue('0')
    await expect(limit).toHaveValue('4')
    await expect(save).toBeDisabled()
  } finally {
    await page.request.post(`${api}/settings`, { data: original })
  }
})

test('formatting a budget does not make it an edit after a settings refresh', async ({ page }) => {
  await page.goto('/#/usage')
  const budget = page.getByLabel('Monthly AI budget (USD)')
  const original = await (await page.request.get(`${api}/settings`)).json()
  await budget.fill((original.budget / 1_000_000).toFixed(2))
  await page.getByLabel('Agent tool calls per turn').fill('4')
  try {
    await page.request.post(`${api}/settings`, { data: { budget: 0 } })
    await page.evaluate(() =>
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true })),
    )
    await expect(budget).toHaveValue('0')
    await expect(page.getByLabel('Agent tool calls per turn')).toHaveValue('4')
  } finally {
    await page.request.post(`${api}/settings`, { data: original })
  }
})

test('private AI turns have a separate daily limit and save only changed values', async ({
  page,
}) => {
  await page.goto('/#/usage')
  const daily = page.getByLabel('Daily private AI turns per user')
  const save = page.getByRole('button', { name: 'Save' })
  const original = await daily.inputValue()
  for (const invalid of ['-1', '1.5', '1001']) {
    await daily.fill(invalid)
    await expect(daily).toHaveAttribute('aria-invalid', 'true')
    await expect(save).toBeDisabled()
  }
  const budget = page.getByLabel('Monthly AI budget (USD)')
  const previous = await budget.inputValue()
  await daily.fill('1000')
  await budget.fill('0.0000001')
  await expect(save).toBeDisabled()
  await budget.fill(previous)
  try {
    for (const value of [1000, 0]) {
      await daily.fill(String(value))
      const request = page.waitForRequest(
        (req) => req.url() === `${api}/settings` && req.method() === 'POST',
      )
      await save.click()
      expect((await request).postDataJSON()).toEqual({ dailySearchLimit: value })
      await expect(page.getByText('Settings saved')).toBeVisible()
      await expect(daily).toHaveValue(String(value))
    }
  } finally {
    await page.request.post(`${api}/settings`, { data: { dailySearchLimit: Number(original) } })
  }
})

test('holds identify the operation and key without offering to replay unrelated work', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 })
  const key = crypto.randomUUID()
  const job = crypto.randomUUID()
  const charge = { reserved: 200, created_at: '2026-01-01T00:00:00.000Z' }
  const held = [
    { ...charge, id: crypto.randomUUID(), job_id: null, operation: 'query', keyId: key },
    {
      ...charge,
      id: crypto.randomUUID(),
      job_id: null,
      operation: 'analysis',
      keyId: 'environment',
    },
    { ...charge, id: crypto.randomUUID(), job_id: job, operation: 'embedding', keyId: null },
  ]
  const settled = new Set<string>()
  await page.route('**/api/usage', (route) =>
    route.fulfill({
      json: { daily: [], monthly: [], held: held.filter((row) => !settled.has(row.id)) },
    }),
  )
  await page.route('**/api/usage/reconcile', (route) => {
    const { id, cost } = route.request().postDataJSON()
    expect(cost).toBe(0)
    settled.add(id)
    return route.fulfill({ json: { ok: true } })
  })
  // This job failed on a later attempt. Recording the older charge must not retry it.
  const attempt = crypto.randomUUID()
  await mockSync(page, 'jobs', [{ id: job, attempt_id: attempt, state: 'failed' }])
  await page.goto('/#/usage')
  const articles = page.getByRole('article')
  await expect(articles).toHaveCount(3)
  await expect(articles.filter({ hasText: 'Query embedding' })).toContainText(key)
  await expect(articles.filter({ hasText: 'Character draft' })).toContainText('Environment key')
  await expect(articles.filter({ hasText: /Embedding/ })).toContainText('Unknown')
  for (const card of await articles.all()) {
    const amount = card.getByLabel('Verified cost (USD)')
    const record = card.getByRole('button', { name: 'Record cost' })
    await card.getByRole('checkbox').check()
    await amount.fill('2148')
    await expect(record).toBeDisabled()
    await amount.fill('0')
    await record.click()
    await expect(card.getByRole('button', { name: 'Done' })).toBeVisible()
    await expect(card.getByRole('button', { name: 'Retry job' })).toHaveCount(0)
    expect(await card.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
  }
  expect(settled.size).toBe(3)
})

test('Done stays in place when Retry job appears beside it on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const held = job('held', { state: 'held', attempt_id: 'charge' })
  await mockSync(page, 'jobs', [held])
  const usage = {
    daily: [],
    monthly: [],
    held: [
      {
        id: 'charge',
        job_id: held.id,
        operation: 'analysis',
        keyId: null,
        reserved: 200,
        created_at: held.created_at,
      },
    ],
  }
  await page.route(`${api}/usage`, (route) => route.fulfill({ json: usage }))
  await page.route(`${api}/usage/reconcile`, (route) => {
    held.state = 'failed'
    return route.fulfill({ json: { ok: true } })
  })
  await page.goto('/#/usage')
  const card = page.getByRole('article')
  await card.getByLabel('Verified cost (USD)').fill('0.0042')
  await card.getByRole('checkbox').check()
  let answer = () => {}
  const wait = new Promise<void>((resolve) => (answer = resolve))
  await page.route(`${api}/jobs/sync`, async (route) => {
    await wait
    await route.fallback()
  })
  await card.getByRole('button', { name: 'Record cost' }).click()
  const done = card.getByRole('button', { name: 'Done' })
  await expect(done).toBeFocused()
  const place = await done.boundingBox()
  answer()
  await expect(card.getByRole('button', { name: 'Retry job' })).toBeVisible()
  expect(await done.boundingBox()).toEqual(place)
  await expect(done).toBeFocused()
})

test('a refused retry says so while the stickers are still being read again', async ({ page }) => {
  await mockSync(page, 'jobs', [job('failed', { state: 'failed' })])
  await page.route(`${api}/jobs/retry`, (route) =>
    route.fulfill({ status: 409, json: { error: 'Operation not allowed in this state.' } }),
  )
  await page.goto('/#/queue')
  const retry = page.getByRole('button', { name: 'Retry', exact: true })
  await expect(retry).toBeVisible()
  await page.route(`${api}/stickers/sync`, () => {})
  const read = page.waitForRequest(`${api}/stickers/sync`)
  await retry.click()
  await expect(page.getByText('That action is not available in the current state.')).toBeVisible()
  await read
})

test('retry all sends one batch across pages and filters, leaving held jobs alone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 })
  const jobs = [
    job('failed', { state: 'failed' }),
    ...Array.from({ length: 100 }, (_, i) => job(String(i), { state: 'completed' })),
    job('paused', { state: 'paused', stage: 'embedding' }),
    job('held', { state: 'held' }),
  ]
  await mockSync(page, 'jobs', jobs)
  const requests: unknown[] = []
  await page.route(`${api}/jobs/retry*`, (route) => {
    const request = route.request()
    const body = request.postDataJSON()
    requests.push({ method: request.method(), url: request.url(), body })
    for (const item of jobs) {
      if (body.ids?.includes(item.id)) item.state = 'queued'
    }
    return route.fulfill({ json: { accepted: 2, unconfirmed: 0, skipped: 0 } })
  })
  await page.goto('/#/queue')
  const held = page.getByRole('button', { name: 'Held 1', exact: true })
  await held.click()
  const retryAll = page.getByRole('button', { name: 'Retry all (2)' })
  const dialog = page.getByRole('dialog')
  await retryAll.click()
  await expect(dialog).toContainText('$0.005200')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  expect(requests).toEqual([])
  await retryAll.click()
  const read = page.waitForRequest(`${api}/stickers/sync`)
  await dialog.getByRole('button', { name: 'Retry', exact: true }).click()
  await expect(dialog).toContainText('Added 2 jobs back to the queue.')
  await read
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(held).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Queued 2', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /Retry all/ })).toHaveCount(0)
  expect(requests).toEqual([
    { method: 'POST', url: `${api}/jobs/retry-batch`, body: { ids: ['failed', 'paused'] } },
  ])
})

test('retry all sends every ID even when the tab closes before the response', async ({
  context,
}) => {
  const tab = await context.newPage()
  const ids = [crypto.randomUUID(), crypto.randomUUID()]
  await mockSync(
    tab,
    'jobs',
    ids.map((id) => job(id, { state: 'failed' })),
  )
  // Leave the request pending. The tab cannot use a response to submit the next job.
  await tab.route(`${api}/jobs/retry*`, () => undefined)
  await tab.goto('/#/queue')
  await tab.getByRole('button', { name: 'Retry all (2)' }).click()
  const sent = tab.waitForRequest(`${api}/jobs/retry-batch`)
  await tab.getByRole('dialog').getByRole('button', { name: 'Retry', exact: true }).click()
  const request = await sent
  await tab.close()
  expect(request.postDataJSON()).toEqual({ ids })
})
