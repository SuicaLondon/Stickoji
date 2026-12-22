import type { AuditEvent } from '../../contracts/audit.js'

// Only validated writes have a failure target. Never capture a body, URL or exception.
const writes: Record<string, [action: string, target: string, key?: string]> = {
  '/admins/revoke': ['admin.revoke', 'admin', 'userId'],
  '/admins/invitations/create': ['invitation.create', 'invitation'],
  '/admins/invitations/revoke': ['invitation.revoke', 'invitation', 'id'],
  '/collections': ['collection.create', 'collection'],
  '/collections/context': ['collection.context', 'collection', 'id'],
  '/collections/set': ['collection.membership', 'collection', 'collectionId'],
  '/collections/sticker': ['collection.membership', 'collection', 'collectionId'],
  '/sets/context': ['set.context', 'set', 'id'],
  '/stickers/tags': ['sticker.tags', 'sticker', 'id'],
  '/characters': ['character.create', 'character'],
  '/characters/update': ['character.update', 'character', 'id'],
  '/characters/delete': ['character.delete', 'character', 'id'],
  '/characters/collection': ['character.collection', 'character', 'characterId'],
  '/characters/stickers': ['character.assign', 'character', 'characterId'],
  '/characters/variants': ['variant.save', 'variant', 'id'],
  '/characters/variants/delete': ['variant.delete', 'variant', 'id'],
  '/characters/review': ['character.review', 'sticker', 'stickerId'],
  '/stickers/analyze': ['analysis.request', 'sticker', 'id'],
  '/analysis/confirm': ['analysis.request', 'scope', 'id'],
  '/stickers/reviews/edit': ['review.edit', 'sticker', 'stickerId'],
  '/stickers/reviews/decide': ['review.decide', 'sticker', 'stickerId'],
  '/jobs/retry': ['analysis.retry', 'job', 'id'],
  '/jobs/retry-batch': ['analysis.retry', 'job'],
  '/settings': ['settings.update', 'settings'],
  '/usage/reconcile': ['usage.reconcile', 'usage', 'id'],
}

export function writeTarget(path: string, input: unknown): AuditEvent | undefined {
  if (!writes[path]) return
  const [action, targetType, key] = writes[path]
  const data = input as Record<string, unknown>
  const value = key && data[key]
  let targetId = null
  if (typeof value === 'string') targetId = value
  if (action === 'review.decide') {
    return {
      action: 'review.' + data.action,
      targetType,
      targetId,
      changes: { reviewId: String(data.reviewId), baseRevisionId: String(data.baseRevisionId) },
    }
  }
  return { action, targetType, targetId }
}
