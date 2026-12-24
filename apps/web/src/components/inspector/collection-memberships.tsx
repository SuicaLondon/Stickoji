import { useI18n } from '../../hooks/app/use-i18n'
import { routeHref } from '../../hooks/app/use-route'
import type { MembershipReason } from '../../hooks/sticker/use-sticker-memberships'
import type { Collection } from '../../types/api'
import { Hint } from '../ui/hint'

type Row = { collection: Collection; member: boolean; reason: MembershipReason | undefined }

// Each collection that lists the sticker, the reason once known, and whether it is a member.
export function CollectionMemberships({ rows }: { rows: Row[] }) {
  const { messages } = useI18n()
  const m = messages.inspector
  const reasons: Record<MembershipReason, string> = {
    include: m.direct,
    exclude: m.excluded,
    set: m.viaSet,
  }
  if (rows.length === 0) return <Hint tone="warn">{m.noCollections}</Hint>
  return (
    <ul className="flex flex-col gap-1">
      {rows.map(({ collection, member, reason }) => (
        <li key={collection.id} className="flex items-center gap-2">
          <a
            href={routeHref('collections', { collection: collection.id })}
            className="font-medium underline decoration-line-strong underline-offset-2 hover:decoration-ink"
          >
            {collection.name}
          </a>
          {reason && <span className="text-muted">{reasons[reason]}</span>}
          {member && <span className="ml-auto text-ok">{m.member}</span>}
        </li>
      ))}
    </ul>
  )
}
