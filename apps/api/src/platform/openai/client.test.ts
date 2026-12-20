import { afterEach, expect, it, vi } from 'vitest'
import type { KeySource } from '../../contracts/openai-keys.js'
import { testOpenAIKey, withOpenAIKeys } from './client.js'
import { embedText } from './embedding.js'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

function fixture(ids = ['first', 'second']) {
  const source = {
    candidates: vi.fn(async () => ids),
    select: vi.fn<KeySource['select']>(async (id) => 'secret-' + id),
    report: vi.fn<KeySource['report']>(async () => {}),
  }
  const embed = (signal?: AbortSignal) =>
    withOpenAIKeys(source, () => embedText('sensitive query', signal))
  return { source, embed }
}

function mockNetwork() {
  const send = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', send)
  return send
}

function vector() {
  return Response.json({ data: [{ embedding: Array(256).fill(1) }], usage: { prompt_tokens: 2 } })
}

function rejection(status: number, code?: string, headers?: HeadersInit) {
  return Response.json({ error: { code, message: 'secret-error' } }, { status, headers })
}

it('binds the selected key before dispatch and only fails over on explicit key rejection', async () => {
  const { source, embed } = fixture(['first', 'second', 'third'])
  const send = mockNetwork()
    .mockResolvedValueOnce(rejection(401))
    .mockResolvedValueOnce(rejection(429, 'insufficient_quota'))
    .mockResolvedValueOnce(vector())
  await expect(embed()).resolves.toMatchObject({ inputTokens: 2 })
  expect(source.report.mock.calls).toEqual([
    ['first', 'invalid'],
    ['second', 'quota'],
  ])
  expect(send).toHaveBeenCalledTimes(3)
  for (const [index, [url, request]] of send.mock.calls.entries()) {
    const [id] = source.select.mock.calls[index]
    expect(source.select.mock.invocationCallOrder[index]).toBeLessThan(
      send.mock.invocationCallOrder[index],
    )
    expect(url).toBe('https://api.openai.com/v1/embeddings')
    expect(request?.redirect).toBe('error')
    expect(new Headers(request?.headers).get('Authorization')).toBe('Bearer secret-' + id)
  }
})

it('does not leak credentials between concurrent requests or use the environment as a backup', async () => {
  vi.stubEnv('OPENAI_API_KEY', 'never-dispatch')
  const send = mockNetwork().mockImplementation(async () =>
    rejection(429, 'credit_balance_exhausted'),
  )
  const left = fixture(['first'])
  const right = fixture(['second'])
  await Promise.all(
    [left, right, fixture([])].map(({ embed }) =>
      expect(embed()).rejects.toMatchObject({ name: 'NoUsableKey' }),
    ),
  )
  const headers = send.mock.calls.map(([, init]) => new Headers(init?.headers).get('Authorization'))
  expect(headers.sort()).toEqual(['Bearer secret-first', 'Bearer secret-second'])
  expect(left.source.report.mock.calls).toEqual([['first', 'quota']])
  expect(right.source.report.mock.calls).toEqual([['second', 'quota']])
})

it('stops before sending on a key selection error', async () => {
  const send = mockNetwork()
  const { embed, source } = fixture()
  source.select.mockRejectedValueOnce(new Error('sensitive diagnostic'))
  await expect(embed()).rejects.toMatchObject({ name: 'NoUsableKey' })
  expect(source.select).toHaveBeenCalledTimes(1)
  expect(source.report).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
})

it('classifies a missing standalone credential as unavailable before any network request', async () => {
  vi.stubEnv('OPENAI_API_KEY', '')
  const send = mockNetwork()
  await expect(embedText('sample')).rejects.toMatchObject({ name: 'NoUsableKey', statusCode: 401 })
  expect(send).not.toHaveBeenCalled()
})

it('requires a dispatched key on Vercel even when the bot key is configured', async () => {
  vi.stubEnv('VERCEL_ENV', 'production')
  vi.stubEnv('OPENAI_API_KEY', 'bot-only')
  const send = mockNetwork()
  await expect(embedText('sample')).rejects.toMatchObject({ name: 'NoUsableKey', statusCode: 401 })
  expect(send).not.toHaveBeenCalled()
  send.mockResolvedValueOnce(vector())
  await expect(fixture(['assigned']).embed()).resolves.toMatchObject({ inputTokens: 2 })
  expect(new Headers(send.mock.calls[0][1]?.headers).get('Authorization')).toBe(
    'Bearer secret-assigned',
  )
})

it('bounds rate-limit retries on the same key without advancing', async () => {
  const { embed, source } = fixture()
  const send = mockNetwork().mockImplementation(async () => rejection(429, 'rate_limit_exceeded'))
  await expect(embed()).rejects.toMatchObject({ name: 'RateLimited' })
  expect(send).toHaveBeenCalledTimes(3)
  expect(source.select.mock.calls).toEqual([['first'], ['first'], ['first']])
  expect(source.report).toHaveBeenCalledWith('first', 'rate-limit')
})

it('never switches to a different key if the rate-limited key is disabled during backoff', async () => {
  const { embed, source } = fixture()
  const send = mockNetwork().mockResolvedValueOnce(rejection(429))
  source.report.mockImplementationOnce(async () => {
    source.select.mockResolvedValueOnce(null)
  })
  await expect(embed()).rejects.toMatchObject({ name: 'RateLimited' })
  expect(source.select.mock.calls).toEqual([['first'], ['first']])
  expect(send).toHaveBeenCalledTimes(1)
})

it('honors cancellation during rate-limit backoff', async () => {
  const controller = new AbortController()
  const { embed, source } = fixture()
  source.report.mockImplementationOnce(async () => controller.abort())
  const send = mockNetwork().mockResolvedValueOnce(rejection(429))
  await expect(embed(controller.signal)).rejects.toMatchObject({ name: 'RateLimited' })
  expect(send).toHaveBeenCalledTimes(1)
})

it.each([
  [() => rejection(403), 'RejectedRequest'],
  [() => rejection(408), 'UncertainCharge'],
  [() => rejection(503), 'UncertainCharge'],
  [() => rejection(429, 'slow_down', { 'Retry-After': '90' }), 'RateLimited'],
  [() => Response.json({ data: [] }), 'UncertainCharge'],
  [
    () => {
      throw new DOMException('secret', 'TimeoutError')
    },
    'UncertainCharge',
  ],
] as const)('never replays or exposes provider diagnostics on %s', async (reply, name) => {
  const { embed, source } = fixture()
  source.report.mockRejectedValueOnce(new Error('secret report'))
  const send = mockNetwork().mockImplementationOnce(async () => reply())
  const error = await embed().catch((cause: Error) => cause)
  expect(error).toMatchObject({ name, message: 'OpenAI request failed.' })
  expect(JSON.stringify(error)).not.toMatch(/secret|sensitive/)
  expect(send).toHaveBeenCalledTimes(1)
})

it('checks only model-list access and sanitizes the single response per check', async () => {
  const send = mockNetwork()
    .mockResolvedValueOnce(Response.json({ object: 'list', data: [] }))
    .mockResolvedValueOnce(rejection(401))
    .mockResolvedValueOnce(rejection(429, 'api_key_spend_limit_exceeded'))
    .mockRejectedValueOnce(new Error('secret'))
  for (const outcome of [null, 'invalid', 'quota', 'unavailable']) {
    await expect(testOpenAIKey('secret')).resolves.toBe(outcome)
  }
  expect(send).toHaveBeenCalledTimes(4)
  for (const [url, init] of send.mock.calls) {
    const request = new Request(url, init)
    expect(request.url).toBe('https://api.openai.com/v1/models')
    expect(request.method).toBe('GET')
    expect(request.redirect).toBe('error')
    expect(request.headers.get('Authorization')).toBe('Bearer secret')
  }
})
