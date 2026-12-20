import { installProbes, readProbes, resetProbes } from '../bench/probes'
import { job } from '../src/testing/fixtures'
import { api, expect, test } from './test'

test('analysis progress leaves an unrelated form alone', async ({ page }) => {
  await installProbes(page, true)
  // Keep the batch independent of other specs that use the same test catalog.
  const task = job('background', { state: 'running' })
  await page.route(api + '/jobs', (route) => route.fulfill({ json: [task] }))
  await page.route(api + '/stickers', (route) => route.fulfill({ json: [] }))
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
