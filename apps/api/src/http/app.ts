import { OpenAPIHono } from '@hono/zod-openapi'
import { registerMiddleware, type DatabaseError } from './middleware.js'
import { registerRoutes, type Services } from './routes/index.js'
import { registerAccessRoutes } from './routes/access-routes.js'
import type { AccessService } from '../services/access.js'

export function createApp(
  services: Services,
  databaseError: DatabaseError,
  access?: AccessService,
) {
  const app = new OpenAPIHono()
  let previewOrigin
  if (access?.preview) previewOrigin = access.origin
  registerMiddleware(app, databaseError, previewOrigin)
  registerAccessRoutes(app, services.audit, access)
  registerRoutes(app, services, access?.preview)
  return app
}
