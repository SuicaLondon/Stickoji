import { PenLine, Sparkles, Undo2, X, type LucideIcon } from 'lucide-react'
import { useId, useState } from 'react'
import { canEditCatalog } from '../../dashboard'
import { useI18n } from '../../hooks/app/use-i18n'
import type { StickerCharacters } from '../../hooks/characters/use-sticker-characters'
import type { BindingMode, Sticker } from '../../types/api'
import { limits } from '../../utils/characters/character-form'
import { removalMode, type StickerIdentity } from '../../utils/characters/sticker-identities'
import { cn } from '../../utils/shared/cn'
import { Button } from '../ui/button'
import { DisclosureButton } from '../ui/disclosure-button'
import { CharacterLink } from './character-link'
import { CharacterPhoto } from './character-photo'
import { Select } from '../ui/select'
import { IdentityActions } from './identity-actions'

type Corner = { icon: LucideIcon; label: string; mode: BindingMode }

// One character on the sticker: its photo and name, who decided it is there, and a corner
// action that removes it or, once removed, gives the decision back to the AI. A removed row
// stays muted so the exclusion can be seen and undone.
export function IdentityRow({
  sticker,
  identity,
  state,
}: {
  sticker: Sticker
  identity: StickerIdentity
  state: StickerCharacters
}) {
  const { messages, t } = useI18n()
  const m = messages.inspector
  const listId = useId()
  const [open, setOpen] = useState(false)
  const { entry, inferred } = identity
  const { character } = entry
  const excluded = identity.state === 'excluded'
  const busy = state.bind.isPending && state.bind.variables.characterId === character.id
  let Mark = Sparkles
  if (identity.state !== 'inferred') Mark = PenLine
  let note = m.states[identity.state]
  if (excluded && inferred) note = `${note} · ${m.stillMatched}`
  let corner: Corner = {
    icon: X,
    label: t(m.removeIdentity, { name: character.name }),
    mode: removalMode(identity),
  }
  if (excluded)
    corner = { icon: Undo2, label: t(m.restoreIdentity, { name: character.name }), mode: 'inherit' }
  const CornerIcon = corner.icon
  return (
    <li className="flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <span className={cn('flex', excluded && 'opacity-40 grayscale')}>
          <CharacterPhoto sticker={entry.photo} size="row" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <CharacterLink entry={entry} className="self-start font-semibold">
            {character.name}
          </CharacterLink>
          <span className="flex items-center gap-1 text-data text-muted">
            <Mark aria-hidden className="size-3 shrink-0" />
            {note}
          </span>
        </div>
        <Button
          size="icon"
          disabled={!canEditCatalog}
          variant="ghost"
          aria-label={corner.label}
          title={corner.label}
          busy={busy}
          busyLabel=""
          onClick={() =>
            state.bind.mutate({
              characterId: character.id,
              stickerIds: [sticker.id],
              mode: corner.mode,
            })
          }
        >
          <CornerIcon aria-hidden className="size-4" />
        </Button>
        {canEditCatalog && (
          <DisclosureButton
            look="icon"
            open={open}
            controls={listId}
            label={t(m.moreIdentity, { name: character.name })}
            onToggle={() => setOpen(!open)}
          />
        )}
      </div>
      {!excluded && character.variants && character.variants.length > 0 && (
        <Select
          className="ml-15"
          label={messages.variants.appearance}
          disabled={!canEditCatalog || busy}
          value={entry.linked.find((a) => a.sticker.id === sticker.id)?.binding.variantId ?? ''}
          onValueChange={(value) =>
            state.bind.mutate({
              characterId: character.id,
              stickerIds: [sticker.id],
              mode: 'include',
              variantId: value || null,
            })
          }
        >
          <option value="">{messages.variants.base}</option>
          {character.variants.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </Select>
      )}
      {open && (
        <IdentityActions
          id={listId}
          sticker={sticker}
          identity={identity}
          state={state}
          referencesFull={character.referenceStickerIds.length >= limits.references}
        />
      )}
    </li>
  )
}
