import assert from 'node:assert/strict'
import test from 'node:test'
import { reconcile } from './pr-preview.mjs'

const env = {
  GITHUB_REPOSITORY_ID: '123',
  PR_NUMBER: '14',
  GITHUB_RUN_ID: '456',
  GITHUB_RUN_ATTEMPT: '2',
  VERCEL_ORG_ID: 'team_test',
  VERCEL_PROJECT_ID: 'prj_test',
  VERCEL_TOKEN: 'fixture',
}
const host = 'stickoji-123-pr-14.vercel.app'

function preview(uid, overrides = {}) {
  return {
    uid,
    projectId: env.VERCEL_PROJECT_ID,
    meta: { stickojiPreview: '123-pr-14' },
    target: null,
    readyState: 'READY',
    ...overrides,
  }
}

function fixture(deployments, alias) {
  const writes = []
  async function api(path, method = 'GET', body) {
    if (method === 'DELETE') {
      writes.push(path)
      if (path === '/v2/aliases/alias1') alias = undefined
      deployments = deployments.filter((item) => path !== '/v13/deployments/' + item.uid)
      return
    }
    if (method === 'POST') {
      assert.equal(body.alias, host)
      const id = path.split('/')[3]
      alias = { uid: 'alias1', projectId: env.VERCEL_PROJECT_ID, deploymentId: id }
      writes.push(path)
      return
    }
    if (path === '/v4/aliases/' + host) return alias
    const { searchParams, pathname } = new URL(path, 'https://example.test')
    assert.equal(pathname, '/v7/deployments')
    assert.equal(searchParams.get('projectId'), env.VERCEL_PROJECT_ID)
    if (searchParams.has('meta-stickoPreview')) return { deployments: [] }
    assert.equal(searchParams.get('meta-stickojiPreview'), '123-pr-14')
    if (searchParams.has('until')) {
      assert.equal(searchParams.get('until'), '50')
      return { deployments: deployments.slice(1), pagination: { next: null } }
    }
    return { deployments: deployments.slice(0, 1), pagination: { next: 50 } }
  }
  function deploy(origin, marker, run) {
    assert.equal(origin, 'https://' + host)
    assert.equal(marker, '123-pr-14')
    deployments.push(preview('dpl_' + run, { meta: { stickojiPreview: marker, stickojiRun: run } }))
  }
  return { api, deploy, writes }
}

test('two pushes reuse one URL, then closing deletes both deployments and the alias once', async () => {
  const { api, deploy, writes } = fixture([])
  const first = await reconcile('deploy', env, api, deploy)
  const next = { ...env, GITHUB_RUN_ID: '789' }
  assert.equal(await reconcile('deploy', next, api, deploy), first)
  assert.equal(first, 'https://' + host)
  await reconcile('remove', env, api)
  await reconcile('remove', env, api)
  assert.deepEqual(writes, [
    '/v2/deployments/dpl_456-2/aliases',
    '/v2/deployments/dpl_789-2/aliases',
    '/v2/aliases/alias1',
    '/v13/deployments/dpl_456-2',
    '/v13/deployments/dpl_789-2',
  ])
})

test('a PR opened before the rename can remove its own old preview only', async () => {
  const writes = []
  async function api(path, method = 'GET') {
    if (method === 'DELETE') return writes.push(path)
    if (path === '/v4/aliases/' + host) return
    if (path === '/v4/aliases/sticko-123-pr-14.vercel.app') {
      return { uid: 'old', projectId: env.VERCEL_PROJECT_ID, deploymentId: 'dpl_old' }
    }
    const query = new URL(path, 'https://example.test').searchParams
    assert.equal(query.get('projectId'), env.VERCEL_PROJECT_ID)
    if (query.has('meta-stickojiPreview')) return { deployments: [] }
    assert.equal(query.get('meta-stickoPreview'), '123-pr-14')
    const meta = { stickoPreview: '123-pr-14' }
    return {
      deployments: [
        preview('dpl_old', { meta }),
        preview('dpl_prod', { meta, target: 'production' }),
        preview('dpl_other', { meta, projectId: 'prj_other' }),
        preview('dpl_unrelated', { meta: { stickoPreview: '123-pr-140' } }),
      ],
    }
  }
  await reconcile('remove', env, api)
  assert.deepEqual(writes, ['/v2/aliases/old', '/v13/deployments/dpl_old'])
})

test('cleanup skips unrelated, production, promoted and custom deployments across pages', async () => {
  const { api, writes } = fixture([
    preview('dpl_other', { projectId: 'prj_other' }),
    preview('dpl_main', { target: 'production' }),
    preview('dpl_live', { readySubstate: 'PROMOTED' }),
    preview('dpl_custom', { customEnvironment: { id: 'env_staging' } }),
    preview('dpl_pr140', { meta: { stickojiPreview: '123-pr-140' } }),
    preview('dpl_external', { meta: { stickojiPreview: '999-pr-14' } }),
    preview('dpl_untagged', { meta: {} }),
    preview('dpl_failed', { readyState: 'ERROR', target: 'preview' }),
  ])
  await reconcile('remove', env, api)
  assert.deepEqual(writes, ['/v13/deployments/dpl_failed'])
})

test('another deployment cannot lose its alias on deploy or close', async () => {
  const { api, deploy, writes } = fixture([], {
    projectId: env.VERCEL_PROJECT_ID,
    deploymentId: 'dpl_unrelated',
    uid: 'alias1',
  })
  await assert.rejects(reconcile('deploy', env, api, deploy), /another deployment/)
  await reconcile('remove', env, api)
  assert.deepEqual(writes, [])
})

test('rejects missing credentials and malformed PR numbers before calling Vercel', async () => {
  const api = () => assert.fail('unexpected API request')
  await assert.rejects(reconcile('remove', { ...env, VERCEL_TOKEN: '' }, api), /secrets/)
  await assert.rejects(reconcile('remove', { ...env, PR_NUMBER: '../' }, api), /PR scope/)
})
