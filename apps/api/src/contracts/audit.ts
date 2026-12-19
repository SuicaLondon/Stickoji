export type AuditChanges = Record<string, string | number | boolean | null | string[]>
export const auditSources = ['dashboard', 'telegram', 'local'] as const
export const auditOutcomes = ['success', 'skipped', 'denied', 'failed'] as const

export type AuditEvent = {
  action: string
  targetType: string
  targetId: string | null
  outcome?: (typeof auditOutcomes)[number]
  changes?: AuditChanges
}

export type AuditQuery = {
  before?: string
  actorId?: string
  targetId?: string
  limit: number
}
