import { useErrorMessage } from '../../hooks/app/use-error-message'
import { useI18n } from '../../hooks/app/use-i18n'
import type { SearchSession } from '../../hooks/search/use-search-session'
import type { Staleness } from '../../utils/search/search-run'
import { Notice } from '../ui/notice'
import { PanelGrid } from './panel-grid'

export function SearchResults({ session }: { session: SearchSession }) {
  const { messages } = useI18n()
  const errorMessage = useErrorMessage()
  const m = messages.search
  // Changed inputs are the admin's own doing; changed characters came from elsewhere and leave
  // results that may no longer hold, so they warn.
  const staleNotes: Record<Staleness, { text: string; tone: 'info' | 'warn' }> = {
    inputs: { text: m.stale, tone: 'info' },
    cast: { text: m.staleCharacters, tone: 'warn' },
  }
  return (
    <div className="flex flex-col gap-4 px-5 py-5 lg:px-8 lg:pb-8">
      {session.error && <Notice tone="danger">{errorMessage(session.error)}</Notice>}
      {session.stale && (
        <Notice tone={staleNotes[session.stale].tone}>{staleNotes[session.stale].text}</Notice>
      )}
      {session.partial && <Notice tone="warn">{m.partial}</Notice>}
      <PanelGrid session={session} />
    </div>
  )
}
