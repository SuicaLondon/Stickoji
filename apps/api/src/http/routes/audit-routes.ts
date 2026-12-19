import { z, type OpenAPIHono } from '@hono/zod-openapi'
import { auditOutcomes, auditSources, type AuditEvent } from '../../contracts/audit.js'
import { telegramUserId } from '../../platform/telegram/owners.js'
import type { AuditService } from '../../services/audit.js'
import { failure } from '../schemas.js'
import { json } from './json-routes.js'

declare module 'hono' {
  interface ContextVariableMap {
    auditTarget?: AuditEvent
  }
}

const cursor = z
  .string()
  .regex(/^[1-9]\d{0,18}$/)
  .refine((id) => id.length < 19 || id <= '9223372036854775807')
const query = z
  .object({
    before: cursor.optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    actorId: telegramUserId.optional(),
    targetId: z.union([z.uuid(), telegramUserId]).optional(),
  })
  .strict()
const entry = z.object({
  id: cursor,
  occurredAt: z.iso.datetime(),
  source: z.enum(auditSources),
  actorId: telegramUserId.nullable(),
  displayName: z.string().nullable(),
  action: z.string(),
  targetType: z.string(),
  targetId: z.string().nullable(),
  outcome: z.enum(auditOutcomes),
  changes: z.record(
    z.string(),
    z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.string())]),
  ),
})
const page = z.object({
  items: z.array(entry),
  nextBefore: cursor.nullable(),
})

export function registerAuditRoutes(app: OpenAPIHono, audit: AuditService) {
  // Successful changes are recorded in their transaction. Rejections survive a rollback.
  app.use('*', async (c, next) => {
    await next()
    const target = c.get('auditTarget')
    if (!target || c.res.status < 400) return
    await audit.recordFailure(target, c.res.status)
  })

  app.openAPIRegistry.registerPath({
    method: 'get',
    path: '/audit',
    summary: 'Read owner-only audit history, newest first',
    request: { query },
    responses: {
      200: { description: 'Audit history', content: json(page) },
      400: { description: 'Invalid filter or cursor', content: json(failure) },
      401: { description: 'Owner sign-in required', content: json(failure) },
      403: { description: 'Telegram login disabled', content: json(failure) },
    },
  })
  app.get('/audit', async (c) => {
    const parsed = query.safeParse(c.req.query())
    if (!parsed.success) return c.json({ error: 'Invalid audit filters.' }, 400)
    return c.json(page.parse(await audit.list(parsed.data)))
  })
}
