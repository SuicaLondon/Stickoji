import { PencilLine } from 'lucide-react'
import { canEditCatalog, hostedDashboard } from '../../dashboard'
import { useI18n } from '../../hooks/app/use-i18n'
import { routeHref } from '../../hooks/app/use-route'
import type { CharacterEntry } from '../../utils/characters/character-entries'
import type { CollectionPage } from '../../utils/collections/collection-pages'
import type { CollectionGroup } from '../../utils/library/library-groups'
import type { AnalysisScope } from '../../utils/queue/analysis-counts'
import { CollectionCover } from '../collections/collection-cover'
import { StartAnalysis } from '../queue/start-analysis'
import { ButtonLink } from '../ui/button-link'
import { Hint } from '../ui/hint'
import { CollectionSection } from './collection-section'
import { SetSection } from './set-section'
import { StickerFacts } from './sticker-facts'
import type { TileContext } from './sticker-grid'

// A collection's page carries the collection's photo and links to the collection for editing. Its
// analysis button comes last, in one column with those of its sets. Stickers outside every
// collection share a loose page that explains why they are left out.
export function LibraryGroup({
  group,
  page,
  tiles,
  characters,
}: {
  group: CollectionGroup
  page: CollectionPage | undefined
  tiles: TileContext
  characters: CharacterEntry[]
}) {
  const { messages } = useI18n()
  const m = messages.library
  const { collection } = group
  const loose = collection === undefined
  const facts = <StickerFacts stickers={group.stickers} analysis={tiles.analysis} />
  const sets = group.sets.map((set) => (
    <SetSection key={set.key} group={set} tiles={tiles} characters={characters} />
  ))
  let unassigned = m.unassignedHint
  if (hostedDashboard) unassigned = m.unassignedSearch
  if (loose)
    return (
      <CollectionSection title={m.unassigned} facts={facts} hint={unassigned} loose>
        {sets}
      </CollectionSection>
    )
  const scope: AnalysisScope = { type: 'collection', id: collection.id }
  return (
    <CollectionSection
      title={collection.name}
      photo={<CollectionCover page={page} size="row" />}
      facts={facts}
      actions={
        <>
          <ButtonLink href={routeHref('collections', { collection: collection.id })} size="sm">
            {canEditCatalog && <PencilLine aria-hidden className="size-4" />}
            {canEditCatalog && m.edit}
            {!canEditCatalog && m.view}
            <span className="sr-only"> {collection.name}</span>
          </ButtonLink>
          <StartAnalysis
            scope={scope}
            name={collection.name}
            counts={tiles.analysis.countsOf(scope)}
          />
        </>
      }
    >
      {sets.length === 0 && (
        <Hint tone="faint" className="py-4">
          {m.emptyCollection}
        </Hint>
      )}
      {sets}
    </CollectionSection>
  )
}
