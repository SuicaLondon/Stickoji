import { Link2 } from 'lucide-react'
import { useI18n } from '../../hooks/app/use-i18n'

// Marks a sticker set the collection follows.
export function FollowingBadge() {
  const { messages } = useI18n()
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-cover-soft px-2 py-0.5 text-label text-cover-deep">
      <Link2 aria-hidden className="size-3" />
      {messages.collections.following}
    </span>
  )
}
