import type { Page } from '@playwright/test'
import { expect, test } from './test'

async function choose(page: Page, ...names: string[]) {
  await page.goto('/#/search')
  for (const name of names) await page.getByRole('button', { name, exact: true }).click()
}

const panel = (page: Page, mode: string) => page.getByRole('region', { name: mode, exact: true })

test('an empty selection prompts for a collection', async ({ page }) => {
  await page.goto('/#/search')
  await expect(page.getByText('Select at least one collection.', { exact: false })).toBeVisible()
  await page.getByPlaceholder('Search query, in any language').fill('cat')
  await expect(page.getByRole('button', { name: 'Compare all four' })).toBeDisabled()
})

test('a collection with no analyzed members says so', async ({ page }) => {
  await choose(page, 'Cats only')
  await page.getByPlaceholder('Search query, in any language').fill('cat')
  await page.getByRole('button', { name: 'Run Description', exact: true }).click()
  await expect(panel(page, 'Description')).toContainText(
    'The selected collections have no analyzed stickers.',
  )
})

test('each mode runs alone and keeps the other panels', async ({ page }) => {
  await choose(page, 'Daily replies')
  const query = page.getByPlaceholder('Search query, in any language')
  await query.fill('ごろ')
  await page.getByRole('button', { name: 'Run Lettering', exact: true }).click()
  await expect(panel(page, 'Lettering').getByRole('button', { name: /ごろごろ/ })).toBeVisible()
  await expect(panel(page, 'Description')).toContainText('Not run for this query yet.')

  await query.fill('penguin')
  await page.getByRole('button', { name: 'Run Description', exact: true }).click()
  await expect(panel(page, 'Description').getByRole('button', { name: /謝謝你/ })).toBeVisible()
  await page.getByRole('button', { name: 'Run Vector', exact: true }).click()
  await expect(panel(page, 'Vector').getByRole('button', { name: /謝謝你/ })).toBeVisible()
  await expect(panel(page, 'Vector')).toContainText('Provider calls')
  await expect(panel(page, 'Description').getByRole('button', { name: /謝謝你/ })).toBeVisible()

  await page.getByRole('button', { name: 'Run Agent', exact: true }).click()
  const agent = panel(page, 'Agent')
  await expect(agent.getByRole('button', { name: /謝謝你/ })).toBeVisible()
  await expect(agent).toContainText('1 of 5')
  await expect(agent.getByRole('listitem').first()).toContainText('1 result')
})

test('compare runs all four on one scope and never returns unassigned stickers', async ({
  page,
}) => {
  await choose(page, 'Daily replies', 'Cats only')
  await page.getByPlaceholder('Search query, in any language').fill('lounging cat')
  await page.getByRole('button', { name: 'Compare all four' }).click()
  for (const mode of ['Description', 'Vector', 'Agent'])
    await expect(panel(page, mode).getByRole('button', { name: /ごろごろ/ })).toBeVisible()
  await expect(panel(page, 'Lettering')).toContainText('No matches in the selected collections.')
  // Strawberry and frog are not in any collection.
  for (const mode of ['Description', 'Vector', 'Agent']) {
    await expect(panel(page, mode).getByRole('button', { name: /Bye!/ })).toHaveCount(0)
  }
  // Overlapping collections never duplicate a result.
  await expect(panel(page, 'Description').getByRole('listitem')).toHaveCount(1)

  // A changed selection marks the results as stale.
  await page.getByRole('button', { name: 'Cats only', exact: true }).click()
  await expect(page.getByText('The query or collections changed', { exact: false })).toBeVisible()
})

test('a provider outage falls back and keeps working panels', async ({ page }) => {
  await choose(page, 'Daily replies')
  await page.getByPlaceholder('Search query, in any language').fill('penguin outage')
  await page.getByRole('button', { name: 'Compare all four' }).click()
  await expect(panel(page, 'Vector')).toContainText('Answered by Description')
  await expect(panel(page, 'Agent')).toContainText('Answered by Description')
  await expect(panel(page, 'Vector').getByRole('button', { name: /謝謝你/ })).toBeVisible()
  await expect(panel(page, 'Description').getByRole('button', { name: /謝謝你/ })).toBeVisible()
})

test('the agent stops at the configured tool-call limit', async ({ page }) => {
  await page.goto('/#/usage')
  await page.getByLabel('Agent tool calls per turn').fill('2')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Settings saved')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Agent tool calls per turn')).toHaveValue('2')

  await choose(page, 'Daily replies')
  await page.getByPlaceholder('Search query, in any language').fill('exhaust')
  await page.getByRole('button', { name: 'Run Agent', exact: true }).click()
  const agent = panel(page, 'Agent')
  await expect(agent).toContainText('2 of 2')
  await expect(agent.locator('ol').first().getByRole('listitem')).toHaveCount(2)

  await page.goto('/#/usage')
  await page.getByLabel('Agent tool calls per turn').fill('5')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Settings saved')).toBeVisible()
})

test('panels show loading while a comparison runs', async ({ page }) => {
  await page.route('**/api/search', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 800))
    await route.continue()
  })
  await choose(page, 'Daily replies')
  await page.getByPlaceholder('Search query, in any language').fill('penguin')
  await page.getByRole('button', { name: 'Compare all four' }).click()
  await expect(panel(page, 'Agent')).toHaveAttribute('aria-busy', 'true')
  await expect(page.getByRole('button', { name: 'Run Lettering', exact: true })).toBeDisabled()
  await expect(panel(page, 'Agent')).not.toHaveAttribute('aria-busy')
})

test('an API failure is reported without losing the form', async ({ page }) => {
  await page.route('**/api/search', (route) => route.fulfill({ status: 500, body: '{}' }))
  await choose(page, 'Daily replies')
  await page.getByPlaceholder('Search query, in any language').fill('penguin')
  await page.getByRole('button', { name: 'Run Description', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('The API failed.')
  await expect(page.getByPlaceholder('Search query, in any language')).toHaveValue('penguin')
})

test.describe('Traditional Chinese interface', () => {
  test.use({ locale: 'zh-TW' })
  test('keeps lettering and queries in their original language', async ({ page }) => {
    await page.goto('/#/search')
    await page.getByRole('button', { name: 'Daily replies', exact: true }).click()
    await page.getByPlaceholder('搜尋內容，可使用任何語言').fill('謝謝')
    await page.getByRole('button', { name: '比較四種方式' }).click()
    const lettering = page.getByRole('region', { name: '文字', exact: true })
    await expect(lettering.getByRole('button', { name: /謝謝你/ })).toBeVisible()
    await expect(lettering).toContainText('AI 呼叫')
    await expect(page.getByRole('region', { name: '代理', exact: true })).toContainText('工具呼叫')
  })
})
