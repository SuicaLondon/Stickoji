import { Plus } from 'lucide-react'
import { useId, useState } from 'react'
import { canEditCatalog } from '../../dashboard'
import { useErrorMessage } from '../../hooks/app/use-error-message'
import { useI18n } from '../../hooks/app/use-i18n'
import { routeHref } from '../../hooks/app/use-route'
import { useCollectionCharacters } from '../../hooks/characters/use-collection-characters'
import type { Collection } from '../../types/api'
import { Button } from '../ui/button'
import { ButtonLink } from '../ui/button-link'
import { Hint } from '../ui/hint'
import { Notice } from '../ui/notice'
import { Panel } from '../ui/panel'
import { RetryNotice } from '../ui/retry-notice'
import { CharacterPickList } from './character-pick-list'
import { CollectionCharacter } from './collection-character'
import { RemoveStickers } from './remove-stickers'

// The characters analysis should look for in this collection. A character can be linked to any
// number of collections. Linking or unlinking never changes a sticker and never starts analysis;
// removing the character from stickers is its own, confirmed step.
export function CollectionCharacters({ collection }: { collection: Collection }) {
  const { messages, t } = useI18n()
  const errorMessage = useErrorMessage()
  const m = messages.characters
  const headingId = useId()
  const listId = useId()
  const [open, setOpen] = useState(false)
  const state = useCollectionCharacters(collection)
  const { unlinked } = state
  let empty = messages.inspector.allLinked
  if (!state.hasCharacters) empty = messages.inspector.noCharacters
  return (
    <Panel as="section" aria-labelledby={headingId} className="flex flex-col gap-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="mr-auto flex min-w-0 basis-72 flex-col gap-0.5">
          <h2 id={headingId} className="font-display text-title">
            {m.collection.title}
          </h2>
          <p className="text-small text-muted">{m.collection.hint}</p>
        </div>
        {canEditCatalog && (
          <div className="flex flex-wrap gap-2 max-sm:w-full max-sm:*:grow">
            <Button
              size="sm"
              aria-expanded={open}
              aria-controls={listId}
              onClick={() => setOpen(!open)}
            >
              {m.collection.link}
            </Button>
            <ButtonLink
              size="sm"
              variant="ghost"
              href={routeHref('characters', { character: 'new', collection: collection.id })}
            >
              <Plus aria-hidden className="size-3.5" />
              {m.create}
            </ButtonLink>
          </div>
        )}
      </div>
      {state.failed && <RetryNotice query={state.failed} />}
      {open && (
        <CharacterPickList
          id={listId}
          entries={state.others}
          empty={empty}
          busyId={state.busyId}
          labelOf={(entry) => t(messages.inspector.linkIdentity, { name: entry.character.name })}
          onPick={(entry) => state.connect(entry.character.id)}
        />
      )}
      {state.link.error && <Notice tone="danger">{errorMessage(state.link.error)}</Notice>}
      {unlinked && (
        <Notice
          action={
            state.appearancesHere(unlinked).length > 0 && (
              <RemoveStickers
                character={unlinked.character}
                appearances={state.appearancesHere(unlinked)}
              />
            )
          }
        >
          {t(m.collection.unlinked, { name: unlinked.character.name })}
        </Notice>
      )}
      {state.loaded && state.linked.length === 0 && <Hint>{m.collection.empty}</Hint>}
      {state.linked.length > 0 && (
        <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {state.linked.map((entry) => (
            <CollectionCharacter
              key={entry.character.id}
              entry={entry}
              here={state.appearancesHere(entry).length}
              busy={state.busyId === entry.character.id}
              onUnlink={() => state.disconnect(entry.character.id)}
            />
          ))}
        </ul>
      )}
    </Panel>
  )
}
