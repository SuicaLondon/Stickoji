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
  registerMiddleware(app, databaseError, access?.hosted && access.origin)
  registerAccessRoutes(app, services.audit, access)
  registerRoutes(app, services, Boolean(access?.hosted))
  return app
}
