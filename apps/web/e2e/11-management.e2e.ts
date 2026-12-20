import { readFileSync } from 'node:fs'
import { api, expect, mockSync, test } from './test'

const owner = { mode: 'telegram', account: { userId: '1234567890', role: 'owner' } }
const link = 'https://t.me/ExampleBot?start=invite_test'
const invitation = {
  id: '435d4468-5d11-495e-9f96-2ccbe17e7a48',
  expiresAt: '2031-01-01T00:00:00Z',
}

test('a shared management URL stays private in local mode and while signed out', async ({
  page,
}) => {
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.url().startsWith(api)) requests.push(request.url())
  })
  await page.goto('/#/management?tab=keys')
  await expect(page.getByRole('heading', { name: 'Sticker library' })).toBeVisible()
  await expect(page.locator('a[href="#/usage"]')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Management' })).toHaveCount(0)
  expect(requests).not.toContain(api + '/openai-keys')
  await page.goto('about:blank')
  requests.length = 0
  await page.route(api + '/auth/session', (route) =>
    route.fulfill({ json: { mode: 'telegram', account: null } }),
  )
  await page.goto('/#/management?tab=audit')
  const signIn = page.getByRole('link', { name: 'Sign in with Telegram' })
  await expect(signIn).toHaveAttribute('href', '/api/auth/login')
  await page.goto('/#/collections')
  await expect(signIn).toHaveAttribute('href', '/api/auth/login?next=collections')
  expect(new Set(requests)).toEqual(new Set([api + '/auth/session']))
})

test('invited admins can edit the catalog without owner links, requests or deep links', async ({
  page,
}) => {
  const privateRequests: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (/^\/api\/(admins|audit|openai-keys|settings|usage)\b/.test(path)) privateRequests.push(path)
  })
  await page.route(api + '/auth/session', (route) =>
    route.fulfill({ json: { mode: 'telegram', account: { userId: '456', role: 'admin' } } }),
  )
  const job = { stage: 'analysis', created_at: '2026-12-11T00:00:00Z', attempts: 1 }
  await mockSync(page, 'jobs', [
    { ...job, id: '1', sticker_id: 'a', state: 'held' },
    { ...job, id: '2', sticker_id: 'b', state: 'paused', error: 'No usable OpenAI key.' },
  ])

  const library = page.getByRole('heading', { name: 'Sticker library' })
  const privateLinks = page.locator('a[href^="#/usage"], a[href^="#/management"]')
  await page.goto('/#/management?tab=keys')
  await expect(library).toBeVisible()
  await expect(privateLinks).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
  await page.getByRole('navigation').getByRole('link', { name: 'Collections' }).click()
  const create = page.getByRole('form', { name: 'New collection' })
  await create.getByRole('textbox').fill('Admin picks')
  await expect(create.getByRole('button', { name: 'Create' })).toBeEnabled()
  await page.goto('/#/usage')
  await expect(library).toBeVisible()
  await page.goto('/#/queue')
  await expect(page.getByRole('table')).toBeVisible()
  await expect(privateLinks).toHaveCount(0)
  await page.goto('/#/management?tab=audit')
  await expect(library).toBeVisible()
  expect(privateRequests).toEqual([])
})

for (const change of ['signing out', 'switching accounts']) {
  test(`${change} in another tab clears the owner's open invitation`, async ({ page, context }) => {
    let account: typeof owner.account | null = owner.account
    await context.route(api + '/**', (route) => {
      const url = route.request().url()
      // Keep the stream pending. A disconnect would trigger an unrelated session check.
      if (url === api + '/jobs/events') return
      if (url === api + '/jobs/sync' || url === api + '/stickers/sync')
        return route.fulfill({ json: { cursor: '1', reset: true, items: [] } })
      if (url === api + '/auth/session')
        return route.fulfill({ json: { mode: 'telegram', account } })
      if (url === api + '/auth/logout') {
        account = null
        return route.fulfill({ json: { ok: true } })
      }
      if (url === api + '/admins')
        return route.fulfill({ json: { ownerIds: [owner.account.userId], adminIds: [] } })
      if (url === api + '/admins/invitations/create')
        return route.fulfill({ json: { ...invitation, link } })
      return route.fulfill({ json: [] })
    })

    await page.goto('/#/management')
    await expect(page.getByText(owner.account.userId)).toBeVisible()
    await page.getByRole('button', { name: 'Invite admin' }).click()
    const invite = page.getByRole('dialog').getByLabel('Invitation link')
    await expect(invite).toHaveValue(link)

    async function expectOwnerDataCleared() {
      await expect(page.getByRole('dialog', { includeHidden: true })).toHaveCount(0)
      await expect(page.getByText(owner.account.userId)).toHaveCount(0)
      await expect(page.locator('a[href^="#/usage"], a[href^="#/management"]')).toHaveCount(0)
    }

    const other = await context.newPage()
    const signIn = page.getByRole('link', { name: 'Sign in with Telegram' })
    if (change === 'signing out') {
      const checked = page.waitForResponse(api + '/auth/session')
      await other.goto('/')
      await checked
      await expect(other.getByRole('link', { name: 'Management' })).toBeVisible()
      await expect(invite).toBeVisible()
      await expect(invite).toHaveValue(link)
      await other.getByRole('button', { name: 'Sign out' }).click()
      await expect(other.getByRole('link', { name: 'Sign in with Telegram' })).toBeVisible()
      await expect(signIn).toBeVisible()
      await expectOwnerDataCleared()
    }

    // Simulate returning from Telegram in the second tab without touching the first.
    let release = () => {}
    const delayed = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route(api + '/auth/session', async (route) => {
      await delayed
      await route.fallback()
    })
    account = { userId: '456', role: 'admin' }
    await other.goto('/')
    await expect(other.getByRole('heading', { name: 'Sticker library' })).toBeVisible()
    await expect(other.getByRole('link', { name: 'Management' })).toHaveCount(0)
    // Neither the portal nor the original page can stay readable during a stalled check.
    try {
      await expect(invite).toBeHidden({ timeout: 2500 })
      await expect(page.getByText(owner.account.userId)).toBeHidden()
    } finally {
      release()
    }
    await expect(page.getByRole('heading', { name: 'Sticker library' })).toBeVisible()
    await expectOwnerDataCleared()
  })
}

test('a denied owner request rechecks the role even when the account ID is unchanged', async ({
  page,
}) => {
  let role = 'owner'
  await page.route(api + '/auth/session', (route) =>
    route.fulfill({ json: { mode: 'telegram', account: { ...owner.account, role } } }),
  )
  await page.route(api + '/admins', (route) =>
    route.fulfill({ json: { ownerIds: [owner.account.userId], adminIds: [] } }),
  )
  await page.route(api + '/admins/invitations', (route) => route.fulfill({ json: [] }))
  await page.route(api + '/openai-keys', (route) => {
    role = 'admin'
    return route.fulfill({ status: 403, json: { error: 'Owner access required.' } })
  })
  await page.goto('/#/management')
  await expect(page.getByText(owner.account.userId)).toBeVisible()
  await page.getByRole('link', { name: 'API keys' }).click()
  await expect(page.getByRole('heading', { name: 'Sticker library' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Management' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Usage' })).toHaveCount(0)
})

test('owner invitations are shown once and a protected 401 clears owner views', async ({
  page,
}) => {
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
  await expect(page.getByRole('dialog')).toContainText('owner’s AI budget')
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

test('owners can identify admins before Telegram replies and when a profile is private', async ({
  page,
}) => {
  const photo = readFileSync(new URL('./fixtures/strawberry.jpg', import.meta.url)).toString(
    'base64',
  )
  const roster = {
    ownerIds: [owner.account.userId],
    adminIds: ['456', '789'],
    profiles: [
      { userId: '456', displayName: 'Robin Grey' },
      { userId: '789', displayName: null },
      { userId: owner.account.userId, displayName: 'Alex Moon' },
    ],
  }
  let release = () => {}
  const waiting = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(api + '/auth/session', (route) => route.fulfill({ json: owner }))
  await page.route(api + '/admins', (route) => route.fulfill({ json: roster }))
  await page.route(api + '/admins/invitations', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/admins/profile?*', async (route) => {
    const id = new URL(route.request().url()).searchParams.get('userId')
    if (id === owner.account.userId) return route.fulfill({ status: 503, json: {} })
    if (id === '789')
      return route.fulfill({ json: { displayName: null, username: null, photo: null } })
    await waiting
    return route.fulfill({
      json: {
        displayName: 'Robin Green',
        username: 'robin_green',
        photo: 'data:image/jpeg;base64,' + photo,
      },
    })
  })
  await page.goto('/#/management')
  const admin = page.getByRole('listitem').filter({ hasText: '456' }).filter({ hasText: 'Robin' })
  await expect(admin).toContainText('Robin Grey')
  await expect(admin.getByRole('button', { name: 'Remove admin' })).toBeEnabled()
  release()
  await expect(admin).toContainText('Robin Green')
  await expect(admin).toContainText('@robin_green')
  await expect(admin.locator('img')).toHaveJSProperty('complete', true)
  await expect(page.getByText('Alex Moon')).toBeVisible()
  await expect(page.getByText('789', { exact: true })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await admin.getByRole('button', { name: 'Remove admin' }).click()
  await expect(page.getByRole('dialog')).toContainText('456')
  await expect(page.getByRole('dialog')).toContainText('@robin_green')
})

test('owners confirm cancellation and removal separately and see the updated roster', async ({
  page,
}) => {
  const admin = '456'
  const cancelled: unknown[] = []
  const removed: unknown[] = []
  await page.route(api + '/auth/session', (route) => route.fulfill({ json: owner }))
  await page.route(api + '/admins', (route) =>
    route.fulfill({
      json: { ownerIds: [owner.account.userId], adminIds: [admin].slice(removed.length) },
    }),
  )
  await page.route(api + '/admins/invitations', (route) =>
    route.fulfill({ json: [invitation].slice(cancelled.length) }),
  )
  await page.route(api + '/admins/invitations/revoke', (route) => {
    cancelled.push(route.request().postDataJSON())
    return route.fulfill({ json: { ok: true } })
  })
  await page.route(api + '/admins/revoke', (route) => {
    removed.push(route.request().postDataJSON())
    return route.fulfill({ json: { ok: true } })
  })
  await page.goto('/#/management')
  const cancel = page.getByRole('button', { name: 'Cancel invitation' })
  const remove = page.getByRole('button', { name: 'Remove admin' })
  const dialog = page.getByRole('dialog')
  await cancel.click()
  await expect(dialog).toContainText('The link will stop working')
  expect(cancelled).toEqual([])
  await dialog.getByRole('button', { name: 'Cancel invitation' }).click()
  await expect(cancel).toHaveCount(0)
  expect(cancelled).toEqual([{ id: invitation.id }])
  await remove.click()
  await expect(dialog).toContainText('immediately lose dashboard access')
  expect(removed).toEqual([])
  await dialog.getByRole('button', { name: 'Remove admin' }).click()
  await expect(remove).toHaveCount(0)
  expect(removed).toEqual([{ userId: admin }])
  await expect(page.getByText(owner.account.userId)).toBeVisible()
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
  await mockSync(page, 'jobs', [
    { ...job, id: '1', error: 'No usable OpenAI key.' },
    { ...job, id: '2', error: 'Monthly AI budget exhausted.' },
  ])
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

test('owners manage a masked key and confirm disabling or removing the last one', async ({
  page,
}) => {
  const apiKey = 'sk-synthetic-test-1234'
  const id = crypto.randomUUID()
  const key = {
    id,
    suffix: '1234',
    priority: 100,
    enabled: true,
    deleted: false,
    calls: 0,
    inputTokens: 0,
    outputTokens: 0,
    cost: 0,
    reserved: 0,
    lastError: null,
    lastErrorAt: null,
  }
  const actions: unknown[] = []
  await page.route(api + '/auth/session', (route) => route.fulfill({ json: owner }))
  await page.route(api + '/openai-keys', (route) =>
    route.fulfill({
      json: {
        items: [key].slice(0, actions.length),
        environmentActive: actions.length === 0,
        encryptionReady: true,
      },
    }),
  )
  await page.route(api + '/openai-keys/*', (route) => {
    const request = route.request()
    const action = request.url().split('/').at(-1)
    const body = request.postDataJSON()
    actions.push([action, body])
    if (action === 'add') return route.fulfill({ json: { id } })
    if (action === 'update') Object.assign(key, body)
    if (action === 'delete') Object.assign(key, { enabled: false, deleted: true })
    return route.fulfill({ json: { ok: true, error: null } })
  })

  await page.goto('/#/management?tab=keys')
  const dialog = page.getByRole('dialog')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Add key').click()
  await expect(dialog).toContainText('permanently turns off the server key')
  const password = dialog.getByLabel('OpenAI API key')
  await expect(password).toHaveAttribute('type', 'password')
  await password.fill(apiKey)
  await dialog.getByRole('button', { name: 'Add key' }).click()
  const masked = page.getByRole('heading', { name: '•••• 1234' })
  await expect(masked).toBeVisible()
  await expect(dialog).toHaveCount(0)
  expect(await page.content()).not.toContain(apiKey)
  await button('Check').click()
  await expect(page.getByText('Key •••• 1234 can access the model list.')).toBeVisible()
  await button('Disable').click()
  await expect(dialog).toContainText('last enabled key')
  expect(actions).toHaveLength(2)
  await dialog.getByRole('button', { name: 'Disable' }).click()
  await button('Enable').click()
  await expect(button('Disable')).toBeEnabled()
  await button('Details •••• 1234').click()
  await page.getByLabel('Priority').fill('2')
  await button('Save').click()
  await expect(page.getByText('Priority 2')).toBeVisible()
  await button('Remove').click()
  await expect(dialog).toContainText('keep its usage history')
  expect(actions).toHaveLength(5)
  await dialog.getByRole('button', { name: 'Remove' }).click()
  await expect(page.getByRole('heading', { name: 'Removed keys' })).toBeVisible()
  await expect(masked).toBeVisible()
  await expect(button('Check')).toHaveCount(0)
  expect(actions).toEqual([
    ['add', { apiKey, priority: 100, enabled: true }],
    ['test', { id }],
    ['update', { id, enabled: false }],
    ['update', { id, enabled: true }],
    ['update', { id, priority: 2 }],
    ['delete', { id }],
  ])
})
