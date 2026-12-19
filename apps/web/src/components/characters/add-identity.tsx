import { Plus } from 'lucide-react'
import { useId, useState } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import { routeHref } from '../../hooks/app/use-route'
import type { StickerCharacters } from '../../hooks/characters/use-sticker-characters'
import type { Sticker } from '../../types/api'
import { Button } from '../ui/button'
import { ButtonLink } from '../ui/button-link'
import { CharacterPickList } from './character-pick-list'

// Adds a character to the sticker as your own decision, which outranks the AI and survives
// reanalysis. A character that is not in the directory yet can be created from here.
export function AddIdentity({ sticker, state }: { sticker: Sticker; state: StickerCharacters }) {
  const { messages, t } = useI18n()
  const m = messages.inspector
  const listId = useId()
  const [open, setOpen] = useState(false)
  let empty = m.allLinked
  if (!state.hasCharacters) empty = m.noCharacters
  let busyId: string | undefined
  if (state.bind.isPending && state.bind.variables.mode === 'include')
    busyId = state.bind.variables.characterId
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => setOpen(!open)}
        >
          <Plus aria-hidden className="size-3.5" />
          {m.addIdentity}
        </Button>
        <ButtonLink
          size="sm"
          variant="ghost"
          href={routeHref('characters', { character: 'new', sticker: sticker.id })}
        >
          {m.newCharacter}
        </ButtonLink>
      </div>
      {open && (
        <CharacterPickList
          id={listId}
          entries={state.addable}
          empty={empty}
          busyId={busyId}
          labelOf={(entry) => t(m.linkIdentity, { name: entry.character.name })}
          onPick={(entry) =>
            state.bind.mutate({
              characterId: entry.character.id,
              stickerIds: [sticker.id],
              mode: 'include',
            })
          }
        />
      )}
    </div>
  )
}
