import { and, eq, gt, inArray, lte, notInArray, sql } from 'drizzle-orm'
import type { Pool } from 'pg'
import type { Identity } from '../platform/audit-actor.js'
import { orm, transaction } from '../platform/db.js'
import {
  administrators as admins,
  adminInvitations as invites,
  dashboardSessions as sessions,
} from '../platform/schema.js'
import { recordAudit } from './audit-store.js'

export function createAccessRepository(db: Pool, ownerIds: ReadonlySet<string>) {
  const store = orm(db)
  const owners = Array.from(ownerIds, BigInt)
  const now = sql`now()`

  async function list() {
    const rows = await store
      .select({ id: admins.telegram_user_id })
      .from(admins)
      .where(notInArray(admins.telegram_user_id, owners))
      .orderBy(admins.created_at, admins.telegram_user_id)
    return rows.map((row) => String(row.id))
  }

  function revoke(userId: string) {
    return transaction(db, async (client) => {
      const tx = orm(client)
      const removed = await tx.delete(admins).where(eq(admins.telegram_user_id, BigInt(userId)))
      const event = { action: 'admin.revoke', targetType: 'admin', targetId: userId }
      if (!removed.rowCount) return recordAudit(client, { ...event, outcome: 'skipped' })
      await tx.delete(sessions).where(eq(sessions.telegram_user_id, BigInt(userId)))
      await recordAudit(client, event)
    })
  }

  async function adminGrant(userId: string) {
    const [row] = await store
      .select({ id: admins.grant_id })
      .from(admins)
      .where(eq(admins.telegram_user_id, BigInt(userId)))
    return row?.id
  }

  const invitation = { id: invites.id, expiresAt: invites.expires_at }

  function pendingInvitations() {
    return store
      .select(invitation)
      .from(invites)
      .where(gt(invites.expires_at, now))
      .orderBy(invites.expires_at, invites.id)
  }

  function createInvitation(hash: string) {
    return transaction(db, async (client) => {
      const tx = orm(client)
      await tx.delete(invites).where(lte(invites.expires_at, now))
      const [created] = await tx.insert(invites).values({ token_hash: hash }).returning(invitation)
      await recordAudit(client, {
        action: 'invitation.create',
        targetType: 'invitation',
        targetId: created.id,
      })
      return created
    })
  }

  function revokeInvitation(id: string) {
    return transaction(db, async (client) => {
      const removed = await orm(client)
        .delete(invites)
        .where(and(eq(invites.id, id), gt(invites.expires_at, now)))
      if (!removed.rowCount) return false
      await recordAudit(client, {
        action: 'invitation.revoke',
        targetType: 'invitation',
        targetId: id,
      })
      return true
    })
  }

  function claimInvitation(hash: string, userId: string) {
    return transaction(db, async (client) => {
      const tx = orm(client)
      const [invite] = await tx
        .select({ id: invites.id })
        .from(invites)
        .where(and(eq(invites.token_hash, hash), gt(invites.expires_at, now)))
        .for('update')
      const claim = {
        action: 'invitation.claim',
        targetType: 'invitation',
        targetId: invite?.id ?? null,
        changes: { userId },
      }
      if (!invite) {
        await recordAudit(client, { ...claim, outcome: 'denied' })
        return 'unavailable' as const
      }

      // Two different links can race for the same user. Only the winning grant consumes a link.
      const [granted] = await tx
        .insert(admins)
        .values({ telegram_user_id: BigInt(userId) })
        .onConflictDoNothing()
        .returning({ id: admins.grant_id })
      if (!granted) {
        await recordAudit(client, { ...claim, outcome: 'skipped' })
        return 'already' as const
      }
      await tx.delete(invites).where(eq(invites.id, invite.id))
      await recordAudit(client, claim, {
        action: 'admin.grant',
        targetType: 'admin',
        targetId: userId,
        changes: { invitationId: invite.id },
      })
      return 'granted' as const
    })
  }

  async function open(hash: string, identity: Identity, expiresAt: Date) {
    await transaction(db, async (client) => {
      const tx = orm(client)
      await tx.delete(sessions).where(lte(sessions.expires_at, now))
      await tx.insert(sessions).values({
        token_hash: hash,
        telegram_user_id: BigInt(identity.userId),
        display_name: identity.displayName,
        expires_at: expiresAt,
      })
    })
  }

  async function findSession(hash: string, role: 'owner' | 'admin') {
    let eligible = inArray(sessions.telegram_user_id, owners)
    if (role === 'admin') eligible = notInArray(sessions.telegram_user_id, owners)
    const [row] = await store
      .select({
        userId: sessions.telegram_user_id,
        displayName: sessions.display_name,
        expiry: sessions.expires_at,
        grant: admins.grant_id,
      })
      .from(sessions)
      .leftJoin(admins, eq(admins.telegram_user_id, sessions.telegram_user_id))
      .where(and(eq(sessions.token_hash, hash), eligible, gt(sessions.expires_at, now)))
    if (row) return { ...row, userId: String(row.userId) }
  }

  async function close(hash: string) {
    await store.delete(sessions).where(eq(sessions.token_hash, hash))
  }

  return {
    list,
    revoke,
    adminGrant,
    pendingInvitations,
    createInvitation,
    revokeInvitation,
    claimInvitation,
    logClaim: (userId: string, outcome: 'denied' | 'skipped') =>
      recordAudit(db, {
        action: 'invitation.claim',
        targetType: 'invitation',
        targetId: null,
        outcome,
        changes: { userId },
      }),
    open,
    findSession,
    close,
  }
}

export type AccessRepository = ReturnType<typeof createAccessRepository>
