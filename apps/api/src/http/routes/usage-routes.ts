import type { createUsageService } from '../../services/usage.js'
import type { JsonRoutes } from './json-routes.js'
import * as schema from '../schemas.js'

export function registerUsageRoutes(
  routes: JsonRoutes,
  usage: ReturnType<typeof createUsageService>,
) {
  routes.get(
    '/usage',
    'Inspect UTC usage and held charges in microdollars',
    schema.usageSchema,
    usage.usage,
  )
  routes.action(
    '/usage/reconcile',
    'Settle a held attempt after verifying billing',
    schema.reconcileRequest,
    schema.ok,
    (input) => usage.reconcile(input.id, input.cost),
  )
  routes.get(
    '/settings',
    'Read monthly budget, tool limit and daily private search allowance per user',
    schema.settingsSchema,
    usage.settings,
  )
  routes.post(
    '/settings',
    'Update budget, tool limit or daily private search allowance per user',
    schema.settingsSchema.partial().strict(),
    schema.settingsSchema,
    usage.configure,
  )
}
