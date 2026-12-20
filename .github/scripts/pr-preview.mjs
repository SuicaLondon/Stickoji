import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'

function vercelApi(env) {
  return async (path, method = 'GET', body) => {
    const url = new URL(path, 'https://api.vercel.com')
    url.searchParams.set('teamId', env.VERCEL_ORG_ID)
    const response = await fetch(url, {
      method,
      redirect: 'error',
      headers: { Authorization: 'Bearer ' + env.VERCEL_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    })
    if (response.status === 404 && (method === 'DELETE' || path.startsWith('/v4/aliases/'))) return
    if (!response.ok)
      throw new Error(`Vercel ${method} ${url.pathname} failed (${response.status}).`)
    if (method === 'GET') return response.json()
  }
}

function publish(origin, marker, run) {
  // The PR artifact is only uploaded. Do not run its scripts or use its project settings.
  execFileSync(
    'vercel',
    [
      'deploy',
      '--prebuilt',
      '--environment=preview',
      '--force',
      '--yes',
      '--env',
      'DASHBOARD_ORIGIN=' + origin,
      '--meta',
      'stickojiPreview=' + marker,
      '--meta',
      'stickojiRun=' + run,
    ],
    { cwd: 'bundle', stdio: 'inherit' },
  )
}

export async function reconcile(action, env, api = vercelApi(env), deploy = publish) {
  const { GITHUB_REPOSITORY_ID: repo, PR_NUMBER: pr, VERCEL_PROJECT_ID: projectId } = env
  if (![repo, pr].every((value) => /^[1-9]\d*$/.test(value))) throw new Error('Invalid PR scope.')
  if (!projectId || !env.VERCEL_ORG_ID || !env.VERCEL_TOKEN)
    throw new Error('Configure the three Vercel secrets in the preview environment.')
  const marker = repo + '-pr-' + pr
  const host = 'stickoji-' + marker + '.vercel.app'
  const origin = 'https://' + host

  async function list(key = 'stickojiPreview') {
    const query = new URLSearchParams({ projectId, ['meta-' + key]: marker, limit: '100' })
    const matches = new Map()
    for (;;) {
      const page = await api('/v7/deployments?' + query)
      for (const item of page.deployments) {
        // Do not rely on the server honoring the metadata filter.
        if (item.projectId !== projectId || item.meta?.[key] !== marker) continue
        if (item.target !== null && item.target !== 'preview') continue
        if (item.customEnvironment || item.readySubstate === 'PROMOTED') continue
        if (!/^dpl_[\w-]+$/.test(item.uid)) throw new Error('Invalid deployment ID.')
        matches.set(item.uid, item)
      }
      const next = page.pagination?.next
      if (!next) return matches
      if (query.has('until') && next >= Number(query.get('until')))
        throw new Error('Invalid cursor.')
      query.set('until', String(next))
    }
  }

  let alias = await api('/v4/aliases/' + host)
  let existing = await list()
  // The workflow on main can publish a preview before a rename and clean it up after.
  if (action === 'remove' && !alias && !existing.size) {
    existing = await list('stickoPreview')
    if (existing.size) alias = await api('/v4/aliases/sticko-' + marker + '.vercel.app')
  }
  const ownsAlias = alias?.projectId === projectId && existing.has(alias.deploymentId)
  if (action === 'remove') {
    if (ownsAlias) await api('/v2/aliases/' + encodeURIComponent(alias.uid), 'DELETE')
    for (const id of existing.keys()) await api('/v13/deployments/' + id, 'DELETE')
    console.log('Removed %d PR deployments.', existing.size)
    return
  }
  if (action !== 'deploy') throw new Error('Unknown preview operation.')
  if (alias && !ownsAlias) throw new Error('Preview alias belongs to another deployment.')
  const run = env.GITHUB_RUN_ID + '-' + env.GITHUB_RUN_ATTEMPT
  await deploy(origin, marker, run)
  // Vercel can take a moment to include a new deployment in its list.
  for (const wait of [0, 1000, 3000, 6000]) {
    if (wait) await delay(wait)
    const current = [...(await list()).values()].find(
      (item) => item.meta.stickojiRun === run && item.readyState === 'READY',
    )
    if (!current) continue
    await api('/v2/deployments/' + current.uid + '/aliases', 'POST', { alias: host })
    return origin
  }
  throw new Error('Vercel did not report a ready preview for this run.')
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const origin = await reconcile(process.argv[2], process.env)
  if (origin) {
    appendFileSync(process.env.GITHUB_OUTPUT, 'url=' + origin + '\n')
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, '[Open PR preview](' + origin + ')\n')
  }
}
