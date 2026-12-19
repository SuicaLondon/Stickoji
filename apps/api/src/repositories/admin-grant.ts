import { and, eq } from 'drizzle-orm'
import type { AdminGrant } from '../contracts/telegram-admin.js'
import { dashboardGrant, RevokedGrant } from '../platform/audit-actor.js'
import type { orm } from '../platform/db.js'
import { administrators } from '../platform/schema.js'

export async function currentGrant(store: ReturnType<typeof orm>, { userId, grantId }: AdminGrant) {
  const [grant] = await store
    .select({ id: administrators.grant_id })
    .from(administrators)
    .where(
      and(
        eq(administrators.telegram_user_id, BigInt(userId)),
        eq(administrators.grant_id, grantId),
      ),
    )
    .for('share')
  return grant
}

// Hold the same grant until the write commits. Reinviting a user creates a new grant.
export async function lockAdminGrant(
  store: ReturnType<typeof orm>,
  grant: AdminGrant | undefined = dashboardGrant(),
) {
  if (grant && !(await currentGrant(store, grant))) throw new RevokedGrant()
}
