import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { expect, it, vi } from 'vitest'
import { createTelegramLogin } from './login.js'

const config = {
  clientId: '123456',
  clientSecret: 'local-test-secret',
  redirectUri: 'https://example.test/api/auth/callback',
}
const proof = {
  nonce: 'random-test-nonce',
  verifier: 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk',
}
const issuer = 'https://oauth.telegram.org'
const { privateKey, publicKey } = await generateKeyPair('RS256')
const jwks = { keys: [{ ...(await exportJWK(publicKey)), kid: 'test' }] }

async function signedToken(overrides = {}, key = privateKey, alg = 'RS256') {
  const now = Math.floor(Date.now() / 1000)
  return new SignJWT({
    iss: issuer,
    aud: config.clientId,
    sub: '9999999999999999999',
    id: 4294967297,
    name: 'Test Owner',
    iat: now,
    exp: now + 600,
    nonce: proof.nonce,
    ...overrides,
  })
    .setProtectedHeader({ alg, kid: 'test' })
    .sign(key)
}

function fixture(token: string, keys = jwks) {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ id_token: token }))
    .mockResolvedValueOnce(Response.json(keys))
  return { login: createTelegramLogin(config, fetcher), fetcher }
}

it('requests only identity and profile with S256 PKCE and no browser-side secret', () => {
  const login = createTelegramLogin(config, vi.fn())
  const url = new URL(login.authorize({ ...proof, state: 'test-state' }))
  expect(url.origin + url.pathname).toBe(issuer + '/auth')
  expect(Object.fromEntries(url.searchParams)).toEqual({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: 'openid profile',
    state: 'test-state',
    nonce: proof.nonce,
    code_challenge_method: 'S256',
    code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
  })
})

it('exchanges the code once and returns the verified Bot API user ID', async () => {
  const { login, fetcher } = fixture(await signedToken())
  await expect(login.exchange('one-time-code', proof)).resolves.toEqual({
    userId: '4294967297',
    displayName: 'Test Owner',
  })
  expect(fetcher).toHaveBeenCalledTimes(2)
  const request = new Request(...fetcher.mock.calls[0])
  expect(request.url).toBe(issuer + '/token')
  expect(request.method).toBe('POST')
  expect(request.redirect).toBe('error')
  expect(request.headers.get('Authorization')).toBe('Basic ' + btoa('123456:local-test-secret'))
  expect(Object.fromEntries(await request.formData())).toEqual({
    grant_type: 'authorization_code',
    code: 'one-time-code',
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    code_verifier: proof.verifier,
  })
  expect(fetcher.mock.calls[1][0]).toBe(issuer + '/.well-known/jwks.json')
})

it('drops invitation links in a signed profile without losing the verified identity', async () => {
  const { login } = fixture(await signedToken({ name: 'https://t.me/TestBot?start=invite_secret' }))
  await expect(login.exchange('one-time-code', proof)).resolves.toEqual({
    userId: '4294967297',
    displayName: null,
  })
})

it('accepts a canonical decimal profile ID from a Telegram ES256 signing key', async () => {
  const key = await generateKeyPair('ES256')
  const token = await signedToken({ id: '4294967297' }, key.privateKey, 'ES256')
  const { login } = fixture(token, { keys: [{ ...(await exportJWK(key.publicKey)), kid: 'test' }] })
  await expect(login.exchange('code', proof)).resolves.toMatchObject({ userId: '4294967297' })
})

it.each([
  [{ nonce: undefined }, 'nonce'],
  [{ aud: 'wrong' }, 'audience'],
  [{ id: '001' }, 'profile-id'],
  [{ id: '9007199254740992' }, 'profile-id'],
  [{ id: '1e4' }, 'profile-id'],
  [{ exp: 1 }, 'token-time'],
] as const)(
  'classifies verification failures for %j without exposing claims',
  async (claims, stage) => {
    const { login } = fixture(await signedToken(claims))
    await expect(login.exchange('code', proof)).rejects.toMatchObject({ stage })
  },
)

it('discards provider details when reporting a rejected client', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(
      Response.json(
        { error: 'invalid_client', error_description: 'private details' },
        { status: 400 },
      ),
    )
  const error = await createTelegramLogin(config, fetcher)
    .exchange('code', proof)
    .catch((e) => e)
  expect(error).toMatchObject({ stage: 'client-credentials' })
  expect(JSON.stringify(error)).not.toContain('private details')
})

it.each([
  { iss: 'https://other.example' },
  { aud: 'another-bot' },
  { aud: [config.clientId, 'another-bot'] },
  { azp: 'another-bot' },
  { exp: 1 },
  { exp: undefined },
  { iat: undefined },
  { nonce: 'mismatched' },
  { nonce: undefined },
  { sub: undefined },
  { id: undefined },
  { id: Number.MAX_SAFE_INTEGER + 1 },
  { id: -1 },
])('rejects invalid claims %j', async (claims) => {
  const { login } = fixture(await signedToken(claims))
  await expect(login.exchange('code', proof)).rejects.toThrow()
})

it('rejects a token signed with an unrelated key even when the key ID matches', async () => {
  const other = await generateKeyPair('RS256')
  const { login } = fixture(await signedToken({}, other.privateKey))
  await expect(login.exchange('code', proof)).rejects.toThrow()
})

it('does not trust a token from an unsuccessful exchange or expose its response', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(Response.json({ id_token: await signedToken() }, { status: 400 }))
  const login = createTelegramLogin(config, fetcher)
  await expect(login.exchange('code', proof)).rejects.toThrow('Telegram token exchange failed.')
  expect(fetcher).toHaveBeenCalledTimes(1)
})
