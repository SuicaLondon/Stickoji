import { BookUser } from 'lucide-react'
import { canEditCatalog } from '../../dashboard'
import { useI18n } from '../../hooks/app/use-i18n'
import { EmptyState } from '../ui/empty-state'

// The first visit: what a character is for, with the page's New character button above it.
export function DirectoryEmpty() {
  const { messages } = useI18n()
  const m = messages.characters
  return (
    <EmptyState icon={BookUser} title={m.emptyTitle}>
      {canEditCatalog && m.emptyBody}
    </EmptyState>
  )
}
