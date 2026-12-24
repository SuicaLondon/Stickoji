import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { networkInterfaces, tmpdir } from 'node:os'
import { join } from 'node:path'
import { connect } from 'node:net'
import { expect, test } from './test'

// Runs first, against the fresh database.
test('starts with an empty library and explains the next step', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveTitle('Library · Stickoji')
  await expect(page.getByRole('link', { name: 'Stickoji', exact: true })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  await expect(page.getByText('The library is empty')).toBeVisible()
  await page.getByRole('main').getByRole('button', { name: 'Import stickers' }).last().click()
  await expect(page).toHaveURL(/#\/import$/)
  await expect(page.getByLabel('Share link')).toBeVisible()
  await expect(page.locator('input[type=file]')).toHaveCount(0)
})

test('search without collections never searches the library', async ({ page }) => {
  await page.goto('/#/search')
  await expect(page.getByText('Create a collection first.', { exact: false })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Compare all four' })).toBeDisabled()
  const blank = await page.request.post('/api/search', {
    data: { collections: [], query: 'cat', mode: 'compare' },
  })
  expect(await blank.json()).toEqual({ selectionRequired: true, panels: [] })
})

test('empty queue, usage and collections states', async ({ page }) => {
  await page.goto('/#/queue')
  await expect(page.getByText('No analysis jobs yet.')).toBeVisible()
  await page.goto('/#/usage')
  await expect(page.getByText('No usage recorded yet.')).toBeVisible()
  await expect(page.getByText('No held charges.')).toBeVisible()
  await expect(page.getByLabel('Agent tool calls per turn')).toHaveValue('5')
  await page.goto('/#/collections')
  await expect(page.getByText('No collections yet.', { exact: false }).first()).toBeVisible()
})

test.describe('interface language', () => {
  test.use({ locale: 'zh-TW' })
  test('Traditional Chinese is chosen from the browser', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('link', { name: '貼圖庫' }).first()).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-TW')
    await expect(page.getByText('貼圖庫是空的')).toBeVisible()
  })
})

test('keeps an existing language choice until it is changed', async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem('sticko.locale', 'zh-TW'))
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-TW')
  await page.getByLabel('介面語言').selectOption('en')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.getByLabel('Interface language')).toHaveValue('en')
})

test.describe('unsupported language', () => {
  test.use({ locale: 'fr-FR' })
  test('falls back to English and the switch persists', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(page.getByRole('heading', { name: 'Sticker library' })).toBeVisible()
    await page.getByLabel('Interface language').selectOption('zh-TW')
    await expect(page.getByRole('heading', { name: '貼圖庫' })).toBeVisible()
    await page.reload()
    await expect(page.getByRole('heading', { name: '貼圖庫' })).toBeVisible()
    await page.getByLabel('介面語言').selectOption('en')
    await expect(page.getByRole('heading', { name: 'Sticker library' })).toBeVisible()
  })
})

test('the API refuses foreign hosts and origins', async ({ request }) => {
  const foreignHost = await request.get('http://127.0.0.1:4311/health', {
    headers: { Host: 'stickoji.example.com' },
  })
  expect(foreignHost.status()).toBe(403)
  const foreignOrigin = await request.post('/api/collections', {
    headers: { Origin: 'https://evil.example.com' },
    data: { name: 'Nope' },
  })
  expect(foreignOrigin.status()).toBe(403)
})

test('the API and dashboard listen on loopback only', async () => {
  const lan = Object.values(networkInterfaces())
    .flat()
    .find((address) => address && address.family === 'IPv4' && !address.internal)
  test.skip(!lan, 'No non-loopback interface to probe.')
  for (const port of [4311, 5174]) {
    const reachable = await new Promise<boolean>((resolve) => {
      const socket = connect({ host: lan!.address, port, timeout: 1500 })
      socket.once('connect', () => (socket.destroy(), resolve(true)))
      socket.once('error', () => resolve(false))
      socket.once('timeout', () => (socket.destroy(), resolve(false)))
    })
    expect(reachable, `port ${port} on ${lan!.address}`).toBe(false)
  }
})

test('generated API types match the running contract', async () => {
  const output = join(tmpdir(), `stickoji-openapi-${Date.now()}.ts`)
  const bin = join(import.meta.dirname, '..', 'node_modules', '.bin', 'openapi-typescript')
  execFileSync(bin, ['http://127.0.0.1:4311/openapi.json', '-o', output], { stdio: 'pipe' })
  const committed = join(import.meta.dirname, '..', 'src', 'types', 'openapi.ts')
  expect(readFileSync(output, 'utf8')).toBe(readFileSync(committed, 'utf8'))
})
