import type { AuditEvent } from '../contracts/audit.js'
import type { createAuditRepository } from '../repositories/audit-store.js'

export function createAuditService(store: ReturnType<typeof createAuditRepository>) {
  function recordFailure(target: AuditEvent, status: number) {
    let outcome: AuditEvent['outcome'] = 'failed'
    if (target.action === 'admin.revoke' && status === 409) outcome = 'denied'
    return store.record({ ...target, outcome, changes: { ...target.changes, status } })
  }

  return { list: store.list, recordFailure }
}

export type AuditService = ReturnType<typeof createAuditService>
