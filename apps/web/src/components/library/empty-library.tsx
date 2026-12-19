import { canImportTelegram } from '../../dashboard'
import { useI18n } from '../../hooks/app/use-i18n'
import { useRoute } from '../../hooks/app/use-route'
import { Button } from '../ui/button'
import { EmptyState } from '../ui/empty-state'

export function EmptyLibrary() {
  const { messages } = useI18n()
  const { navigate } = useRoute()
  const m = messages.library
  if (!canImportTelegram) return <EmptyState art="album" title={m.emptyTitle} />
  return (
    <EmptyState art="album" title={m.emptyTitle}>
      <p>{m.emptyBody}</p>
      <Button variant="primary" className="mt-3" onClick={() => navigate('import')}>
        {m.importAction}
      </Button>
    </EmptyState>
  )
}
