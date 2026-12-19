import { api, expect, test } from './test'

const owner = { mode: 'telegram', account: { userId: '1234567890', role: 'owner' } }

test('a shared management URL stays private in local mode and while signed out', async ({
  page,
}) => {
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.url().startsWith(api)) requests.push(request.url())
  })
  await page.goto('/#/management?tab=keys')
  await expect(page.getByRole('heading', { name: 'Sticker library' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Management' })).toHaveCount(0)
  expect(requests).not.toContain(api + '/openai-keys')
  await page.goto('about:blank')
  requests.length = 0
  await page.route(api + '/auth/session', (route) =>
    route.fulfill({ json: { mode: 'telegram', account: null } }),
  )
  await page.goto('/#/management?tab=audit')
  await expect(page.getByRole('link', { name: 'Sign in with Telegram' })).toHaveAttribute(
    'href',
    '/api/auth/login',
  )
  expect(new Set(requests)).toEqual(new Set([api + '/auth/session']))
})

test('owner invitations are shown once and a protected 401 clears owner views', async ({
  page,
}) => {
  const link = 'https://t.me/ExampleBot?start=invite_test'
  const invitation = {
    id: '435d4468-5d11-495e-9f96-2ccbe17e7a48',
    expiresAt: '2031-01-01T00:00:00Z',
  }
  let creates = 0
  await page.route(api + '/auth/session', (route) => route.fulfill({ json: owner }))
  await page.route(api + '/admins', (route) =>
    route.fulfill({ json: { ownerIds: [owner.account.userId], adminIds: [] } }),
  )
  await page.route(api + '/admins/invitations', (route) =>
    route.fulfill({ json: [invitation].slice(0, creates) }),
  )
  await page.route(api + '/admins/invitations/create', (route) => {
    creates++
    return route.fulfill({ json: { ...invitation, link } })
  })
  await page.route(api + '/openai-keys', (route) =>
    route.fulfill({ status: 401, json: { error: 'Sign in.' } }),
  )
  await page.goto('/#/management')
  await expect(page.getByText(owner.account.userId)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Remove admin' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Invite admin' }).click()
  await expect(page.getByRole('dialog').getByLabel('Invitation link')).toHaveValue(link)
  await page.keyboard.press('Escape')
  // Escape hides the native dialog before its close event unmounts the invitation.
  await expect(page.getByRole('dialog', { includeHidden: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Cancel invitation' })).toBeVisible()
  expect(creates).toBe(1)
  expect(await page.content()).not.toContain(link)
  await page.getByRole('link', { name: 'API keys' }).click()
  await expect(page.getByRole('link', { name: 'Sign in with Telegram' })).toBeVisible()
  await expect(page.getByRole('navigation')).toHaveCount(0)
  expect(await page.content()).not.toContain(owner.account.userId)
})

test('a missing key and a spent budget have separate remedies', async ({ page }) => {
  const job = {
    state: 'paused',
    stage: 'analysis',
    created_at: '2026-12-11T00:00:00Z',
    attempts: 1,
    sticker_id: 'a',
  }
  await page.route(api + '/auth/session', (route) => route.fulfill({ json: owner }))
  await page.route(api + '/jobs', (route) =>
    route.fulfill({
      json: [
        { ...job, id: '1', error: 'No usable OpenAI key.' },
        { ...job, id: '2', error: 'Monthly AI budget exhausted.' },
      ],
    }),
  )
  await page.goto('/#/queue')
  await expect(
    page.getByText('Paused jobs: 1. No usable OpenAI key.', { exact: false }),
  ).toBeVisible()
  await expect(
    page.getByText('Paused jobs: 1. The monthly AI budget', { exact: false }),
  ).toBeVisible()
  await expect(page.getByRole('link', { name: 'API keys' })).toHaveAttribute(
    'href',
    '#/management?tab=keys',
  )
  await expect(page.getByRole('link', { name: 'Open settings' })).toHaveAttribute('href', '#/usage')
})
