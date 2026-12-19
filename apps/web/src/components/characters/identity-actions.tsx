import { useI18n } from '../../hooks/app/use-i18n'
import type { StickerCharacters } from '../../hooks/characters/use-sticker-characters'
import type { Sticker } from '../../types/api'
import type { StickerIdentity } from '../../utils/characters/sticker-identities'
import { Button } from '../ui/button'

// What else this sticker can do for the character: stand for it, help recognize it, or give a
// manual decision back to the AI. A done or impossible action stays in place and says so.
export function IdentityActions({
  id,
  sticker,
  identity,
  state,
  referencesFull,
}: {
  id: string
  sticker: Sticker
  identity: StickerIdentity
  state: StickerCharacters
  referencesFull: boolean
}) {
  const { messages, t } = useI18n()
  const m = messages.inspector
  const { character } = identity.entry
  const isAvatar = character.avatarStickerId === sticker.id
  const isReference = character.referenceStickerIds.includes(sticker.id)
  const updating = state.update.isPending && state.update.variables.id === character.id
  const manual = identity.state === 'included' || identity.state === 'confirmed'
  let avatarLabel = m.setAvatar
  if (isAvatar) avatarLabel = m.isAvatar
  let referenceLabel = m.addReference
  if (isReference) referenceLabel = m.isReference
  let referenceReason: string | undefined
  if (referencesFull && !isReference)
    referenceReason = t(m.referencesFull, { name: character.name })
  return (
    <div id={id} className="flex flex-col gap-1.5 pl-15">
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          unavailable={isAvatar}
          busy={updating && state.update.variables?.avatarStickerId === sticker.id}
          onClick={() => state.update.mutate({ id: character.id, avatarStickerId: sticker.id })}
        >
          {avatarLabel}
        </Button>
        <Button
          size="sm"
          unavailable={isReference || referencesFull}
          title={referenceReason}
          busy={updating && state.update.variables?.referenceStickerIds !== undefined}
          onClick={() =>
            state.update.mutate({
              id: character.id,
              referenceStickerIds: [...character.referenceStickerIds, sticker.id],
            })
          }
        >
          {referenceLabel}
        </Button>
        {manual && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              state.bind.mutate({
                characterId: character.id,
                stickerIds: [sticker.id],
                mode: 'inherit',
              })
            }
          >
            {m.useAiResult}
          </Button>
        )}
      </div>
      {referenceReason && <p className="text-data text-muted">{referenceReason}</p>}
    </div>
  )
}
