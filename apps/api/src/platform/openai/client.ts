import { AsyncLocalStorage } from 'node:async_hooks'
import { setTimeout as delay } from 'node:timers/promises'
import { createOpenAI } from '@ai-sdk/openai'
import { APICallError } from 'ai'
import type { KeyError, KeySource } from '../../contracts/openai-keys.js'

const baseURL = 'https://api.openai.com/v1'
const keys = new AsyncLocalStorage<{ source: KeySource; apiKey?: string; signal?: AbortSignal }>()

export function withOpenAIKeys<T>(source: KeySource, call: () => Promise<T>) {
  return keys.run({ source }, call)
}

export function requestDeadline(ms: number, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(ms)
  if (signal) return AbortSignal.any([timeout, signal])
  return timeout
}

// Leave room in the pilot input estimate for schema overhead and 512px frames.
// A local rejection must release the reservation without creating a billing hold.
export function checkPromptSize(system: string, prompt: string, frames = 0) {
  const textBytes = Buffer.byteLength(system) + Buffer.byteLength(prompt)
  if (textBytes + frames * 1600 > 36_000) throw sanitized('rejected')
}

export function checkEmbeddingInput(text: string) {
  if (!text.trim() || Buffer.byteLength(text) > 8000) throw sanitized('rejected')
}

export function openAIClient() {
  const current = keys.getStore()
  let apiKey = current?.apiKey
  // Standalone local tools can use the environment. Hosted calls require a budget reservation.
  if (!current && !process.env.VERCEL_ENV) apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) throw sanitized('unavailable', 401)
  return createOpenAI({
    apiKey,
    baseURL,
    fetch(url, init) {
      let signal = current?.signal ?? init?.signal
      if (current?.signal && init?.signal) signal = AbortSignal.any([current.signal, init.signal])
      return fetch(url, { ...init, signal, redirect: 'error' })
    },
  })
}

const quotaCodes = new Set([
  'insufficient_quota',
  'credit_balance_exhausted',
  'api_key_spend_limit_exceeded',
  'project_spend_limit_exceeded',
  'organization_spend_limit_exceeded',
  'organization_usage_limit_exceeded',
])

function classify(status?: number, body?: string): KeyError {
  if (status === 401) return 'invalid'
  if (status === 429) {
    try {
      const { error } = JSON.parse(body ?? '')
      if (quotaCodes.has(error.code ?? error.type)) return 'quota'
    } catch {
      // A missing or malformed code does not prove the key is out of credit.
    }
    return 'rate-limit'
  }
  if (status && status >= 400 && status < 500 && status !== 408) return 'rejected'
  return 'uncertain'
}

// A successful check verifies model-list access only. Never dispatch inference here.
export async function testOpenAIKey(apiKey: string): Promise<KeyError | null> {
  try {
    const response = await fetch(baseURL + '/models', {
      headers: { Authorization: 'Bearer ' + apiKey },
      signal: requestDeadline(10_000),
      redirect: 'error',
    })
    if (response.ok) {
      if (Array.isArray((await response.json()).data)) return null
      return 'unavailable'
    }
    const failure = classify(response.status, await response.text())
    if (failure !== 'uncertain') return failure
  } catch {
    // Never expose transport diagnostics or provider data.
  }
  return 'unavailable'
}

const errorNames = {
  invalid: 'NoUsableKey',
  quota: 'NoUsableKey',
  unavailable: 'NoUsableKey',
  'rate-limit': 'RateLimited',
  uncertain: 'UncertainCharge',
  rejected: 'RejectedRequest',
}

function sanitized(reason: KeyError, statusCode?: number) {
  return Object.assign(new Error('OpenAI request failed.'), {
    name: errorNames[reason],
    statusCode,
  })
}

async function backoff(attempt: number, signal: AbortSignal, header?: string) {
  if (attempt >= 2) return false
  let wait = 250 * 2 ** attempt + Math.random() * 100
  if (header) {
    const seconds = Number(header)
    let retry = seconds * 1000
    if (!Number.isFinite(seconds)) retry = Date.parse(header) - Date.now()
    if (retry > 5000) return false
    if (retry > wait) wait = retry
  }
  await delay(wait, undefined, { signal }).catch(() => undefined)
  return !signal.aborted
}

// Fail closed on key lookup. A failed diagnostic write must never mask the charge outcome.
async function tryKeyStore<T>(operation: () => Promise<T>) {
  try {
    return await operation()
  } catch {
    return undefined
  }
}

export async function openAIRequest<T>(call: () => Promise<T>, signal = requestDeadline(45_000)) {
  const source = keys.getStore()?.source
  if (!source) {
    // Standalone tools using the environment key still make one attempt only.
    try {
      return await call()
    } catch (error) {
      if (error instanceof Error && error.name === 'NoUsableKey')
        throw sanitized('unavailable', 401)
      if (APICallError.isInstance(error)) {
        throw sanitized(classify(error.statusCode, error.responseBody), error.statusCode)
      }
      throw sanitized('uncertain')
    }
  }

  const ids = await tryKeyStore(() => source.candidates())
  for (const id of ids ?? []) {
    for (let attempt = 0; ; attempt++) {
      if (signal.aborted) throw sanitized('rejected')
      const apiKey = await tryKeyStore(() => source.select(id))
      if (apiKey === null) {
        // Rate-limit retries must stay on the original key.
        if (attempt > 0) throw sanitized('rate-limit')
        break
      }
      if (!apiKey) throw sanitized('unavailable')
      if (signal.aborted) throw sanitized('rejected')
      try {
        return await keys.run({ source, apiKey, signal }, call)
      } catch (cause) {
        const response = APICallError.isInstance(cause) ? cause : undefined
        const reason = classify(response?.statusCode, response?.responseBody)
        await tryKeyStore(() => source.report(id, reason))
        if (reason === 'invalid' || reason === 'quota') break
        const retryAfter = response?.responseHeaders?.['retry-after']
        if (reason === 'rate-limit' && (await backoff(attempt, signal, retryAfter))) continue
        throw sanitized(reason, response?.statusCode)
      }
    }
  }
  throw sanitized('unavailable')
}
