import { createHash } from 'node:crypto'
import { createRemoteJWKSet, customFetch, jwtVerify } from 'jose'
import { z } from 'zod'
import { displayName } from '../audit-actor.js'

const issuer = 'https://oauth.telegram.org'
const tokenResponse = z.object({ id_token: z.string().min(1) })
const profile = z.object({
  id: z.int().positive(),
  sub: z.string().min(1),
  name: z.string().optional(),
  preferred_username: z.string().optional(),
})

type Config = { clientId: string; clientSecret: string; redirectUri: string }
type Proof = { nonce: string; verifier: string }

export function createTelegramLogin(
  { clientId, clientSecret, redirectUri }: Config,
  fetcher: typeof fetch = fetch,
) {
  const keys = createRemoteJWKSet(new URL('/.well-known/jwks.json', issuer), {
    [customFetch]: fetcher,
  })

  function authorize({ state, nonce, verifier }: Proof & { state: string }) {
    const url = new URL('/auth', issuer)
    url.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid profile',
      state,
      nonce,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
    }).toString()
    return url.href
  }

  async function exchange(code: string, { nonce, verifier }: Proof) {
    const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString('base64')
    const response = await fetcher(`${issuer}/token`, {
      method: 'POST',
      headers: { Authorization: `Basic ${credentials}` },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
        client_id: clientId,
        code_verifier: verifier,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok) throw new Error('Telegram token exchange failed.')
    const { id_token } = tokenResponse.parse(await response.json())
    const { payload } = await jwtVerify(id_token, keys, {
      issuer,
      audience: clientId,
      algorithms: ['RS256'],
      requiredClaims: ['exp', 'nonce'],
      maxTokenAge: '5 minutes',
    })
    if (
      payload.nonce !== nonce ||
      payload.aud !== clientId ||
      (payload.azp !== undefined && payload.azp !== clientId)
    ) {
      throw new Error('Invalid Telegram login proof.')
    }
    // The Bot API uses the numeric profile ID. The OIDC subject is a separate identifier.
    const user = profile.parse(payload)
    return {
      userId: String(user.id),
      displayName: displayName(user.name || user.preferred_username),
    }
  }

  return { authorize, exchange }
}
