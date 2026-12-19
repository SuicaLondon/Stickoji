import type { OpenAPIHono, z } from '@hono/zod-openapi'
import { bodyLimit } from 'hono/body-limit'
import {
  telegramConfirmRequest,
  telegramConfirmSchema,
  telegramPreviewRequest,
  telegramPreviewSchema,
  type TelegramImportFailure,
} from '../../catalog/telegram-contract.js'
import type { Result } from '../../contracts/result.js'
import { dashboardGrant } from '../../platform/audit-actor.js'
import type { createTelegramImportService } from '../../services/telegram-imports.js'
import { failure } from '../schemas.js'
import { errorResponses, json } from './json-routes.js'

type TelegramImports = ReturnType<typeof createTelegramImportService>

const importErrors = {
  'invalid-link': { status: 400, message: 'Enter a Telegram sticker set share link.' },
  'not-found': { status: 404, message: 'Sticker set or import preview not found.' },
  conflict: { status: 409, message: 'This sticker set cannot be imported.' },
  upstream: { status: 502, message: 'Telegram could not provide the sticker set. Try again.' },
} as const satisfies Record<TelegramImportFailure, { status: number; message: string }>

export function registerTelegramRoutes(app: OpenAPIHono, imports?: TelegramImports) {
  function register<T extends z.ZodType>(
    path: string,
    summary: string,
    input: T,
    output: z.ZodType,
    run: (
      service: TelegramImports,
      data: z.output<T>,
      signal: AbortSignal,
    ) => Promise<Result<unknown, TelegramImportFailure>>,
  ) {
    app.openAPIRegistry.registerPath({
      method: 'post',
      path,
      summary,
      request: { body: { required: true, content: json(input) } },
      responses: {
        200: { description: 'Success', content: json(output) },
        ...errorResponses,
        413: { description: 'Request exceeds 2 KiB', content: json(failure) },
        502: { description: 'Telegram request failed', content: json(failure) },
        503: { description: 'Telegram import is disabled', content: json(failure) },
      },
    })

    app.post(
      path,
      bodyLimit({
        maxSize: 2048,
        onError: (c) => c.json({ error: 'Request exceeds 2 KiB.' }, 413),
      }),
      async (c) => {
        if (!imports) return c.json({ error: 'Telegram import is not configured.' }, 503)
        const parsed = input.safeParse(await c.req.json().catch(() => null))
        if (!parsed.success) return c.json({ error: 'Invalid Telegram import request.' }, 400)
        const result = await run(imports, parsed.data, c.req.raw.signal)
        if (!result.ok) {
          const { message, status } = importErrors[result.reason]
          return c.json({ error: message }, status)
        }
        return c.json(output.parse(result.value))
      },
    )
  }

  register(
    '/imports/telegram/preview',
    'Preview a Telegram sticker set from its share link',
    telegramPreviewRequest,
    telegramPreviewSchema,
    (service, { link }, signal) => service.preview(link, signal),
  )
  register(
    '/imports/telegram/confirm',
    'Import the previewed Telegram sticker set',
    telegramConfirmRequest,
    telegramConfirmSchema,
    (service, { id }, signal) => service.confirm(id, signal, undefined, dashboardGrant()),
  )
}
