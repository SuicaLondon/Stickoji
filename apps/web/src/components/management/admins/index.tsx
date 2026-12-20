import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Mail, RefreshCw, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { ApiError, get, post } from '../../../api/client'
import { keys } from '../../../api/query-keys'
import { hostedAdminAccess, hostedDashboard } from '../../../dashboard'
import { useAction } from '../../../hooks/app/use-action'
import { useErrorMessage } from '../../../hooks/app/use-error-message'
import { useI18n } from '../../../hooks/app/use-i18n'
import { Button } from '../../ui/button'
import { ConfirmDialog } from '../../ui/confirm-dialog'
import { Hint } from '../../ui/hint'
import { Notice } from '../../ui/notice'
import { Panel } from '../../ui/panel'
import { RetryNotice } from '../../ui/retry-notice'
import { Skeleton } from '../../ui/skeleton'
import { Expires, InvitationDialog, type Invitation } from './invitation'
import { TelegramAccount } from './telegram-account'

type Removal = { kind: 'admin' | 'invitation'; id: string }
const readOnly = hostedDashboard && !hostedAdminAccess
const resources = [keys.admins, keys.invitations, keys.audit]
function revoke({ kind, id }: Removal) {
  if (kind === 'admin') return post('/admins/revoke', { userId: id })
  return post('/admins/invitations/revoke', { id })
}

export function AdminsPanel({ userId }: { userId: string }) {
  const { messages, t } = useI18n()
  const m = messages.management
  const client = useQueryClient()
  const errorMessage = useErrorMessage()
  const admins = useQuery({ queryKey: keys.admins, queryFn: () => get('/admins') })
  const pending = useQuery({
    queryKey: keys.invitations,
    queryFn: () => get('/admins/invitations'),
  })
  const [invitation, setInvitation] = useState<Invitation>()
  const [creating, setCreating] = useState(false)
  const [failed, setFailed] = useState(false)
  const [target, setTarget] = useState<Removal>()
  const removal = useAction(revoke, resources)

  function refresh() {
    for (const queryKey of resources) void client.invalidateQueries({ queryKey })
  }

  function refreshRoster() {
    refresh()
    void client.invalidateQueries({ queryKey: keys.adminProfiles })
  }

  // Only this dialog can hold a usable link. Keep it out of the mutation cache.
  async function invite() {
    setCreating(true)
    setFailed(false)
    removal.reset()
    try {
      setInvitation(await post('/admins/invitations/create', {}))
    } catch {
      setFailed(true)
    } finally {
      setCreating(false)
      refresh()
    }
  }

  function confirm() {
    if (!target) return
    setFailed(false)
    removal.mutate(target, { onSettled: () => setTarget(undefined) })
  }

  if (admins.isLoadingError) return <RetryNotice query={admins} />
  if (pending.isLoadingError) return <RetryNotice query={pending} />
  if (!admins.data || !pending.data)
    return (
      <div role="status">
        <span className="sr-only">{messages.common.loading}</span>
        <Skeleton className="h-56" />
      </div>
    )

  const { adminIds, ownerIds, profiles } = admins.data
  const names = new Map(profiles?.map(({ userId, displayName }) => [userId, displayName]))
  const confirmations = {
    admin: { title: m.removeTitle, label: m.remove, hint: m.removeHint },
    invitation: { title: m.cancelTitle, label: m.cancel, hint: m.cancelHint },
  }
  const stale =
    removal.variables?.kind === 'invitation' &&
    removal.error instanceof ApiError &&
    removal.error.status === 409
  return (
    <div className="flex flex-col gap-5">
      <Panel as="section" className="flex flex-col gap-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-heading">{m.roster}</h2>
          <div className="ml-auto flex items-center gap-2">
            <Button
              className="max-sm:size-10 max-sm:px-0"
              aria-label={m.refresh}
              title={m.refresh}
              busy={admins.isFetching || pending.isFetching}
              onClick={refreshRoster}
            >
              {!admins.isFetching && !pending.isFetching && (
                <RefreshCw aria-hidden className="size-4" />
              )}
              <span className="max-sm:hidden">{m.refresh}</span>
            </Button>
            <Button variant="primary" disabled={readOnly} onClick={invite} busy={creating}>
              {!creating && <UserPlus aria-hidden className="size-4" />}
              {m.invite}
            </Button>
          </div>
        </div>
        <Hint>{m.permissions}</Hint>
        {admins.isRefetchError && <RetryNotice query={admins} />}
        {pending.isRefetchError && <RetryNotice query={pending} />}
        {failed && <Notice tone="danger">{m.createFailed}</Notice>}
        {stale && <Notice tone="warn">{m.stale}</Notice>}
        {removal.isError && !stale && <Notice tone="danger">{errorMessage(removal.error)}</Notice>}
        {removal.isSuccess && removal.variables.kind === 'admin' && (
          <Notice tone="ok">{t(m.removed, { id: removal.variables.id })}</Notice>
        )}
        {removal.isSuccess && removal.variables.kind === 'invitation' && (
          <Notice tone="ok">{t(m.cancelled, { id: removal.variables.id.slice(0, 8) })}</Notice>
        )}
        {!adminIds.length && <p className="border-t border-line pt-4">{m.noAdmins}</p>}
        {adminIds.length > 0 && (
          <ul className="divide-y divide-line border-t border-line">
            {adminIds.map((id) => (
              <li
                key={id}
                className="flex flex-wrap items-center justify-between gap-2 py-3 last:pb-0"
              >
                <div className="min-w-0 flex-1 basis-44">
                  <TelegramAccount userId={id} recordedName={names.get(id)} />
                </div>
                <Button
                  className="ml-auto"
                  variant="danger"
                  disabled={readOnly}
                  size="sm"
                  onClick={() => setTarget({ kind: 'admin', id })}
                >
                  {m.remove}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <div className="grid gap-5 xl:grid-cols-2">
        <Panel as="section" className="flex flex-col gap-3 p-5">
          <h2 className="font-display text-heading">{m.pending}</h2>
          {pending.data.length === 0 && (
            <div className="flex flex-1 flex-col items-center justify-center gap-1 py-3 text-center">
              <span className="mb-2 flex size-14 -rotate-3 items-center justify-center rounded-slot border-2 border-dashed border-line-strong slot">
                <Mail aria-hidden className="size-6 text-faint" />
              </span>
              <p className="font-display text-title">{m.empty}</p>
              <Hint>{m.duration}</Hint>
            </div>
          )}
          <ul className="divide-y divide-line empty:hidden">
            {pending.data.map(({ id, expiresAt }) => (
              <li
                key={id}
                className="flex flex-wrap items-center justify-between gap-2 py-3 last:pb-0"
              >
                <div className="flex flex-col">
                  <span className="font-mono text-body">{id.slice(0, 8)}</span>
                  <Expires time={expiresAt} />
                </div>
                <Button
                  variant="danger"
                  disabled={readOnly}
                  size="sm"
                  onClick={() => setTarget({ kind: 'invitation', id })}
                >
                  {m.cancel}
                </Button>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel as="section" className="flex flex-col gap-3 p-5">
          <h2 className="font-display text-heading">{m.owners}</h2>
          <Hint>{m.ownerHint}</Hint>
          <ul className="divide-y divide-line border-t border-line">
            {ownerIds.map((id) => (
              <li key={id} className="flex items-center gap-2 py-3 last:pb-0">
                <TelegramAccount userId={id} recordedName={names.get(id)} />
                {userId === id && (
                  <span className="shrink-0 rounded-full bg-sunken px-2 py-0.5 text-label text-muted">
                    {m.you}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      </div>
      {invitation && (
        <InvitationDialog invitation={invitation} onClose={() => setInvitation(undefined)} />
      )}
      {target && (
        <ConfirmDialog
          open
          title={t(confirmations[target.kind].title, { id: target.id.split('-')[0] })}
          confirmLabel={confirmations[target.kind].label}
          tone="danger"
          busy={removal.isPending}
          holdOpen={removal.isPending}
          onConfirm={confirm}
          onClose={() => setTarget(undefined)}
        >
          {target.kind === 'admin' && (
            <TelegramAccount userId={target.id} recordedName={names.get(target.id)} />
          )}
          {confirmations[target.kind].hint}
        </ConfirmDialog>
      )}
    </div>
  )
}
