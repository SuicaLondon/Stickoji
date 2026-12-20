import { job } from '../src/testing/fixtures'
import { api, expect, test } from './test'

test('queue pages stay bounded and a live refresh leaves keyboard focus alone', async ({
  page,
}) => {
  const history = Array.from({ length: 205 }, (_, i) =>
    job(String(i), { sticker_id: 'sticker-' + i }),
  )
  await page.route(api + '/jobs', (route) => route.fulfill({ json: history }))
  await page.goto('/#/queue')
  const queued = page.getByRole('button', { name: /^Queued / })
  const older = page.getByRole('button', { name: 'Show older jobs' })
  const rows = page.locator('tbody tr')
  const first = rows.first().getByRole('link')
  await queued.click()
  await expect(rows).toHaveCount(100)
  await older.click()
  await expect(rows).toHaveCount(100)
  await expect(first).toHaveAttribute('href', /sticker=sticker-100$/)
  await expect(first).toBeFocused()
  await older.click()
  await expect(rows).toHaveCount(5)
  await expect(first).toBeFocused()
  await expect(older).toBeDisabled()

  // The final page disappears while the user is interacting with the filters.
  await queued.focus()
  for (const item of history.slice(195)) item.state = 'completed'
  await expect(queued).toHaveText('Queued195')
  await expect(queued).toBeFocused()
  await expect(rows).toHaveCount(95)
  await page.getByRole('button', { name: 'Show newer jobs' }).click()
  await expect(first).toHaveAttribute('href', /sticker=sticker-0$/)
  await older.click()
  await page.getByRole('button', { name: /^All / }).click()
  await expect(rows).toHaveCount(100)
  await expect(first).toHaveAttribute('href', /sticker=sticker-0$/)
})
