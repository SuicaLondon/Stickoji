import { z, type OpenAPIHono } from '@hono/zod-openapi'
import { keyErrorCodes } from '../../contracts/openai-keys.js'
import type { Result } from '../../contracts/result.js'
import type { OpenAIKeyService } from '../../services/openai-keys.js'
import { byId, failure, ok } from '../schemas.js'
import { json } from './json-routes.js'

const priority = z.number().int().min(0).max(2_147_483_647)
const error = z.enum(keyErrorCodes).nullable()
const total = z.number().int().nonnegative()
const summary = byId.extend({
  suffix: z.string().length(4),
  priority,
  enabled: z.boolean(),
  deleted: z.boolean(),
  lastError: error,
  lastErrorAt: z.iso.datetime().nullable(),
  calls: total,
  cost: total,
  reserved: total,
  inputTokens: total,
  outputTokens: total,
})
const overview = z.object({
  items: z.array(summary),
  encryptionReady: z.boolean(),
  environmentActive: z.boolean(),
})
const add = z
  .object({
    apiKey: z
      .string()
      .trim()
      .min(12)
      .max(1024)
      .regex(/^sk-[A-Za-z0-9_-]+$/)
      .openapi({ format: 'password', writeOnly: true }),
    priority: priority.default(100),
    enabled: z.boolean().default(true),
  })
  .strict()
const update = byId
  .extend({ priority: priority.optional(), enabled: z.boolean().optional() })
  .strict()
  .refine((input) => input.priority !== undefined || input.enabled !== undefined)
const denied = {
  401: { description: 'Owner sign-in required', content: json(failure) },
  403: { description: 'Owner access required', content: json(failure) },
}

export function registerOpenAIKeyRoutes(
  app: OpenAPIHono,
  service: OpenAIKeyService,
  wake: () => void,
) {
  app.openAPIRegistry.registerPath({
    method: 'get',
    path: '/openai-keys',
    summary: 'List masked keys and lifetime usage in microdollars, including removed keys',
    responses: { 200: { description: 'OpenAI keys', content: json(overview) }, ...denied },
  })
  app.get('/openai-keys', async (c) => c.json(overview.parse(await service.list())))

  function register<T extends z.ZodType>(
    action: 'add' | 'update' | 'delete' | 'test',
    summary: string,
    input: T,
    output: z.ZodType,
    run: (input: z.output<T>) => Promise<Result<unknown, 'not-found' | 'vault-unavailable'>>,
  ) {
    const path = '/openai-keys/' + action
    app.openAPIRegistry.registerPath({
      method: 'post',
      path,
      summary,
      request: { body: { required: true, content: json(input) } },
      responses: {
        200: { description: 'Result', content: json(output) },
        ...denied,
        400: { description: 'Invalid input', content: json(failure) },
        404: { description: 'Key not found', content: json(failure) },
        409: { description: 'Encryption unavailable', content: json(failure) },
      },
    })
    app.post(path, async (c) => {
      const parsed = input.safeParse(await c.req.json().catch(() => null))
      // Never echo a validation issue. An unexpected field name can itself be a credential.
      if (!parsed.success) return c.json({ error: 'Invalid OpenAI key request.' }, 400)
      c.set('auditTarget', {
        action: 'openai-key.' + action,
        targetType: 'openai-key',
        targetId: byId.safeParse(parsed.data).data?.id ?? null,
      })
      const result = await run(parsed.data)
      if (!result.ok) {
        if (result.reason === 'not-found') return c.json({ error: 'OpenAI key not found.' }, 404)
        return c.json({ error: 'OpenAI key encryption is not configured.' }, 409)
      }
      if (action !== 'test') wake()
      return c.json(output.parse(result.value))
    })
  }

  register('add', 'Add a key and retire the environment fallback', add, byId, service.add)
  register('update', 'Set key priority or availability', update, ok, service.update)
  register('delete', 'Erase a key and retain its usage', byId.strict(), ok, service.remove)
  register(
    'test',
    'Check a stored key against the OpenAI models endpoint',
    byId.strict(),
    ok.extend({ error }),
    service.test,
  )
}
