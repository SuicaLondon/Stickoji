import { Plus } from 'lucide-react'
import { canEditCatalog } from '../../dashboard'
import type { CharacterCatalogState } from '../../hooks/characters/use-character-catalog'
import { useCharacterDirectory } from '../../hooks/characters/use-character-directory'
import { useI18n } from '../../hooks/app/use-i18n'
import { routeHref } from '../../hooks/app/use-route'
import { ButtonLink } from '../ui/button-link'
import { Hint } from '../ui/hint'
import { PageHeader } from '../ui/page-header'
import { RetryNotice } from '../ui/retry-notice'
import { SearchField } from '../ui/search-field'
import { CharacterCard } from './character-card'
import { DirectoryEmpty } from './directory-empty'
import { DirectoryFilters } from './directory-filters'
import { DirectorySkeleton } from './directory-skeleton'

// Every character by its photo, like the pages of a field guide, with a search over names,
// aliases and species.
export function CharacterDirectory({ catalog }: { catalog: CharacterCatalogState }) {
  const { messages } = useI18n()
  const m = messages.characters
  const directory = useCharacterDirectory(catalog)
  const loaded = catalog.entries !== undefined
  const known = directory.entries.length > 0
  return (
    <>
      <PageHeader title={m.title}>
        {known && (
          <SearchField
            label={m.search}
            value={directory.text}
            onValueChange={directory.setText}
            className="w-full sm:w-72"
          />
        )}
        {canEditCatalog && (
          <ButtonLink variant="primary" href={routeHref('characters', { character: 'new' })}>
            <Plus aria-hidden className="size-4" />
            {m.create}
          </ButtonLink>
        )}
      </PageHeader>
      <div className="flex flex-col gap-4 px-5 pb-5 lg:px-8 lg:pb-8">
        {known && <Hint>{m.hint}</Hint>}
        {catalog.failed && <RetryNotice query={catalog.failed} />}
        {known && (
          <DirectoryFilters
            entries={directory.entries}
            collections={catalog.collections}
            value={directory.filter}
            onChange={directory.setFilter}
          />
        )}
        {!loaded && !catalog.failed && <DirectorySkeleton />}
        {loaded && !known && <DirectoryEmpty />}
        {known && directory.shown.length === 0 && <Hint className="py-6">{m.noMatch}</Hint>}
        {directory.shown.length > 0 && (
          <ul className="grid grid-cols-shelf gap-4 lg:gap-5">
            {directory.shown.map((entry) => (
              <li key={entry.character.id}>
                <CharacterCard entry={entry} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  )
}
