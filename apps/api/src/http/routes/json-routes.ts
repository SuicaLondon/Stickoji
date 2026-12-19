import type { OpenAPIHono, z } from '@hono/zod-openapi'
import { success, type FailureReason, type Result } from '../../contracts/result.js'
import { failure, none } from '../schemas.js'
import { writeTarget } from './audit-targets.js'

export const json = (body: z.ZodType) => ({ 'application/json': { schema: body } })

export const errorResponses = {
  400: { description: 'Invalid input', content: json(failure) },
  404: { description: 'Missing record', content: json(failure) },
  409: { description: 'Conflicting state', content: json(failure) },
  502: { description: 'Provider unavailable', content: json(failure) },
  500: { description: 'Internal failure', content: json(failure) },
}

const serviceErrors = {
  'invalid-identity': {
    status: 400,
    message: 'Check the character name, ID and variant ownership.',
  },
  'still-motion': { status: 400, message: 'Still stickers cannot have motion.' },
  'analysis-size': { status: 400, message: 'The analysis exceeds the 8000-byte embedding limit.' },
  'not-found': { status: 404, message: 'Record not found.' },
  budget: { status: 409, message: 'Monthly AI budget exhausted.' },
  provider: { status: 502, message: 'Character generation failed. Check usage before retrying.' },
  'bot-unavailable': {
    status: 502,
    message: 'Could not verify the Telegram bot. Try again later.',
  },
  conflict: { status: 409, message: 'Action unavailable in the current state.' },
} as const satisfies Record<FailureReason, { status: number; message: string }>

export function createJsonRoutes(app: OpenAPIHono) {
  function register<T extends z.ZodType>(
    method: 'get' | 'post',
    path: string,
    summary: string,
    input: T,
    output: z.ZodType,
    run: (data: z.output<T>) => Promise<Result<unknown>>,
  ) {
    app.openAPIRegistry.registerPath({
      method,
      path,
      summary,
      ...(method === 'post' && { request: { body: { required: true, content: json(input) } } }),
      responses: { 200: { description: 'Success', content: json(output) }, ...errorResponses },
    })
    app.on(method.toUpperCase(), path, async (c) => {
      let raw: unknown = {}
      if (method === 'post') raw = await c.req.json().catch(() => null)
      const parsed = input.safeParse(raw)
      if (!parsed.success) {
        const error = parsed.error.issues.map((i) => i.path.join('.') + ' ' + i.message).join(', ')
        return c.json({ error }, 400)
      }
      if (method === 'post') c.set('auditTarget', writeTarget(path, parsed.data))
      const result = await run(parsed.data)
      if (!result.ok) {
        const error = serviceErrors[result.reason]
        return c.json({ error: error.message }, error.status)
      }
      // Validate the serialized form, including dates from PostgreSQL.
      return c.json(output.parse(JSON.parse(JSON.stringify(result.value))))
    })
  }

  return {
    get(path: string, summary: string, output: z.ZodType, run: () => Promise<unknown>) {
      register('get', path, summary, none, output, async () => success(await run()))
    },
    post<T extends z.ZodType>(
      path: string,
      summary: string,
      input: T,
      output: z.ZodType,
      run: (data: z.output<T>) => Promise<unknown>,
    ) {
      register('post', path, summary, input, output, async (data) => success(await run(data)))
    },
    action<T extends z.ZodType>(
      path: string,
      summary: string,
      input: T,
      output: z.ZodType,
      run: (data: z.output<T>) => Promise<Result<unknown>>,
    ) {
      register('post', path, summary, input, output, run)
    },
  }
}

export type JsonRoutes = ReturnType<typeof createJsonRoutes>
