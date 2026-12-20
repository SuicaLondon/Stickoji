import { useQuery } from '@tanstack/react-query'
import { UserRound } from 'lucide-react'
import { get } from '../../../api/client'
import { keys } from '../../../api/query-keys'
import { hostedAdminAccess, hostedDashboard } from '../../../dashboard'

type Props = {
  userId: string
  recordedName?: string | null
}

// The roster stays usable while Telegram fills in optional details. Permissions and
// destructive actions always refer to the numeric ID, even when two names match.
export function TelegramAccount({ userId, recordedName }: Props) {
  const { data } = useQuery({
    queryKey: [...keys.adminProfiles, userId],
    queryFn: () => get('/admins/profile', { userId }),
    enabled: recordedName !== undefined && (!hostedDashboard || hostedAdminAccess),
    gcTime: 0,
    staleTime: 5 * 60_000,
    retry: false,
  })
  const name = data?.displayName ?? recordedName
  const username = data?.username
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-full bg-sunken text-muted">
        {data?.photo && <img className="size-full object-cover" alt="" src={data.photo} />}
        {!data?.photo && <UserRound aria-hidden className="size-5" />}
      </span>
      <div className="min-w-0 text-small text-muted">
        {(name || username) && (
          <div className="flex flex-wrap items-baseline gap-x-2 wrap-anywhere">
            {name && <bdi className="text-body font-bold text-ink">{name}</bdi>}
            {username && <bdi dir="ltr">@{username}</bdi>}
          </div>
        )}
        <div className="flex flex-wrap items-baseline gap-x-2">
          Telegram ID
          <span className="font-mono text-data">{userId}</span>
        </div>
      </div>
    </div>
  )
}
