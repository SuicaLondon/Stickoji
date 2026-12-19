import { SearchForm } from '../components/search/search-form'
import { SearchResults } from '../components/search/search-results'
import { PageHeader } from '../components/ui/page-header'
import { useI18n } from '../hooks/app/use-i18n'
import { useSearchSession } from '../hooks/search/use-search-session'

export function SearchPage() {
  const { messages } = useI18n()
  const session = useSearchSession()
  return (
    <div className="flex flex-col">
      <PageHeader title={messages.search.title} />
      <SearchForm session={session} />
      <SearchResults session={session} />
    </div>
  )
}
