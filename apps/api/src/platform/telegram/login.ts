import { createHash } from 'node:crypto'
import { createRemoteJWKSet, customFetch, errors, jwtVerify } from 'jose'
import { z } from 'zod'
import { displayName } from '../audit-actor.js'
import { telegramUserId } from './owners.js'

const issuer = 'https://oauth.telegram.org'
const tokenResponse = z.object({ id_token: z.string().min(1) })
const profile = z.object({
  id: z.union([z.int().positive().transform(String), telegramUserId]),
  sub: z.string().min(1),
  name: z.string().optional(),
  preferred_username: z.string().optional(),
})

type Config = { clientId: string; clientSecret: string; redirectUri: string }
type Proof = { nonce: string; verifier: string }

// Only fixed categories may reach the logs. Provider errors can include entire tokens.
export class TelegramLoginError extends Error {
  constructor(
    readonly stage:
      | 'client-credentials'
      | 'authorization-code'
      | 'token-request'
      | 'token-response'
      | 'signing-algorithm'
      | 'signing-key'
      | 'signature'
      | 'issuer'
      | 'audience'
      | 'nonce'
      | 'token-time'
      | 'claims'
      | 'profile-id'
      | 'profile',
  ) {
    super('Telegram token exchange failed.')
  }
}

function verificationFailure(error: unknown): TelegramLoginError {
  if (error instanceof errors.JOSEAlgNotAllowed) return new TelegramLoginError('signing-algorithm')
  if (error instanceof errors.JWSSignatureVerificationFailed)
    return new TelegramLoginError('signature')
  if (error instanceof errors.JWTExpired) return new TelegramLoginError('token-time')
  if (error instanceof errors.JWTClaimValidationFailed) {
    if (error.claim === 'nonce') return new TelegramLoginError('nonce')
    if (error.claim === 'aud') return new TelegramLoginError('audience')
    if (error.claim === 'iss') return new TelegramLoginError('issuer')
    if (['iat', 'nbf', 'exp'].includes(error.claim)) return new TelegramLoginError('token-time')
    return new TelegramLoginError('claims')
  }
  if (error instanceof errors.JWTInvalid || error instanceof errors.JWSInvalid)
    return new TelegramLoginError('token-response')
  return new TelegramLoginError('signing-key')
}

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
    }).catch(() => {
      throw new TelegramLoginError('token-request')
    })
    const body = await response.json().catch(() => null)
    if (!response.ok) {
      if (response.status === 401 || body?.error === 'invalid_client')
        throw new TelegramLoginError('client-credentials')
      if (body?.error === 'invalid_grant') throw new TelegramLoginError('authorization-code')
      throw new TelegramLoginError('token-request')
    }
    const result = tokenResponse.safeParse(body)
    if (!result.success) throw new TelegramLoginError('token-response')
    const { id_token } = result.data
    const { payload } = await jwtVerify(id_token, keys, {
      issuer,
      audience: clientId,
      algorithms: ['RS256', 'ES256'],
      requiredClaims: ['exp', 'nonce'],
      maxTokenAge: '5 minutes',
    }).catch((error) => {
      throw verificationFailure(error)
    })
    if (payload.nonce !== nonce) throw new TelegramLoginError('nonce')
    if (payload.aud !== clientId || (payload.azp !== undefined && payload.azp !== clientId))
      throw new TelegramLoginError('audience')
    // The Bot API uses the numeric profile ID. The OIDC subject is a separate identifier.
    const user = profile.safeParse(payload)
    if (!user.success) {
      if (user.error.issues.some((issue) => issue.path[0] === 'id'))
        throw new TelegramLoginError('profile-id')
      throw new TelegramLoginError('profile')
    }
    return {
      userId: user.data.id,
      displayName: displayName(user.data.name || user.data.preferred_username),
    }
  }

  return { authorize, exchange }
}
