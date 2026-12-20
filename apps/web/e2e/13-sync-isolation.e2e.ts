import { installProbes, readProbes, resetProbes } from '../bench/probes'
import { job } from '../src/testing/fixtures'
import { api, expect, mockSync, test } from './test'

test('analysis progress leaves an unrelated form alone', async ({ page }) => {
  await installProbes(page, true)
  // Keep the batch independent of other specs that use the same test catalog.
  const task = job('background', { state: 'running' })
  await mockSync(page, 'jobs', [task])
  await mockSync(page, 'stickers', [])
  await page.goto('/#/import')
  const field = page.getByLabel('Share link')
  const queue = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /queue/i })
  await expect(queue).toHaveAccessibleName('Analysis queue 1')
  await resetProbes(page)
  await field.fill('https://t.me/addstickers/StillTyping')
  // Verify that the render probe is actually observing this page.
  expect((await readProbes(page)).inMain).toBeGreaterThan(0)
  await resetProbes(page)

  // The next poll should update the badge without disturbing the current form.
  task.state = 'completed'
  await expect(queue).toHaveAccessibleName('Analysis queue')
  const rendered = await readProbes(page)
  expect(rendered.renders).toBeGreaterThan(0)
  expect(rendered.inMain).toBe(0)
  await expect(field).toHaveValue('https://t.me/addstickers/StillTyping')
  await expect(field).toBeFocused()
})

test('the queue inserts a delta in order and drops a deleted job on reset', async ({ page }) => {
  const failed = (id: string, sticker_id: string) => job(id, { sticker_id, state: 'failed' })
  const history = [failed('a', 'first'), failed('c', 'last')]
  await mockSync(page, 'jobs', history)
  await mockSync(page, 'stickers', [])
  // Only returning to this tab should trigger a refresh.
  await page.route(api + '/jobs/events', () => {})
  const refresh = async () => {
    const response = page.waitForResponse(api + '/jobs/sync')
    await page.evaluate(() =>
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true })),
    )
    return (await response).json()
  }
  await page.goto('/#/queue')
  const links = page.locator('tbody a[href*="sticker="]')
  await expect(links).toHaveText([/^first/, /^last/])

  history.splice(1, 0, failed('b', 'middle'))
  expect(await refresh()).toMatchObject({ reset: false, items: [{ id: 'b' }] })
  await expect(links).toHaveText([/^first/, /^middle/, /^last/])

  history.shift()
  expect(await refresh()).toMatchObject({ reset: true, items: [{ id: 'b' }, { id: 'c' }] })
  await expect(links).toHaveText([/^middle/, /^last/])
})
