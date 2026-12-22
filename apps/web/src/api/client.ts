import type { GetPath, GetResponse, PostBody, PostPath, PostResponse } from '../types/api'
import type { paths } from '../types/openapi'

export const sessionExpired = 'stickoji:session-expired'
export const accessDenied = 'stickoji:access-denied'
let pending = new AbortController()

export function abortRequests() {
  pending.abort()
  pending = new AbortController()
}

// The Vite proxy forwards /api to the local API with the browser's Host header.
const base = '/api'

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export function isQueueUnavailable(error: unknown) {
  return (
    error instanceof ApiError &&
    error.status === 502 &&
    error.message.startsWith('Analysis queue unavailable')
  )
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  // A query can abort a read it no longer needs. Signing out still aborts every request.
  let signal = pending.signal
  if (init?.signal) signal = AbortSignal.any([signal, init.signal])
  try {
    response = await fetch(base + path, { ...init, signal })
  } catch {
    throw new ApiError(0, 'API unreachable.')
  }
  const body = await response.json().catch(() => null)
  if (response.status === 401) window.dispatchEvent(new Event(sessionExpired))
  if (response.status === 403 && path !== '/auth/session')
    window.dispatchEvent(new Event(accessDenied))
  if (!response.ok) {
    throw new ApiError(response.status, body?.error ?? response.statusText)
  }
  return body as T
}

type Query<P extends GetPath> = paths[P]['get'] extends { parameters: { query?: infer Q } }
  ? Q
  : never

// Pass the query's signal, so a superseded refresh stops downloading and parsing.
export function get<P extends GetPath>(path: P, query?: Query<P>, signal?: AbortSignal) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) params.set(key, String(value))
  }
  if (params.size) return request<GetResponse<P>>(path + '?' + params, { signal })
  return request<GetResponse<P>>(path, { signal })
}

export function logout() {
  return request('/auth/logout', { method: 'POST' })
}

export function post<P extends PostPath>(path: P, body: PostBody<P>, signal?: AbortSignal) {
  const json = JSON.stringify(body)
  return request<PostResponse<P>>(path, {
    method: 'POST',
    signal,
    // Keep the batch in flight on tab close. Browsers reject keepalive bodies over 64 KiB.
    // The batch contains only ASCII UUIDs, so the string length is its byte length.
    keepalive: path === '/jobs/retry-batch' && json.length <= 64 * 1024,
    headers: { 'Content-Type': 'application/json' },
    body: json,
  })
}

export const assetUrl = (digest: string) => `${base}/assets/${digest}`
export const framePreviewUrl = (digest: string) => `${base}/assets/${digest}/preview`
export const jobEventsUrl = `${base}/jobs/events`

export async function downloadArtwork(digest: string, signal: AbortSignal) {
  const response = await fetch(assetUrl(digest), { signal })
  signal.throwIfAborted()
  if (response.status === 401) window.dispatchEvent(new Event(sessionExpired))
  if (!response.ok) throw new ApiError(response.status, response.statusText)
  return response.blob()
}
