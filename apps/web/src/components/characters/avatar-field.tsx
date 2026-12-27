import { useId, useState } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import type { CharacterForm } from '../../hooks/characters/use-character-form'
import type { Sticker } from '../../types/api'
import { useStickerMap } from '../../hooks/sticker/use-stickers'
import { StickerChoice } from '../sticker/sticker-choice'
import { Button } from '../ui/button'
import { CharacterPhoto } from './character-photo'

// The sticker that stands for the character. Until one is chosen, the first reference stands in,
// as it does on the character's card.
export function AvatarField({ form }: { form: CharacterForm }) {
  const { messages } = useI18n()
  const m = messages.characters
  const labelId = useId()
  const hintId = useId()
  const stickers = useStickerMap()
  // The form's base when the picker opened, which a choice there builds on.
  const [began, setBegan] = useState<CharacterForm['base']>()
  const { avatarStickerId, referenceStickerIds } = form.values
  let avatar: Sticker | undefined
  if (avatarStickerId !== null) avatar = stickers.get(avatarStickerId)
  const standIn = stickers.get(referenceStickerIds[0] ?? '')
  let hint = m.avatarHint
  if (avatar === undefined && standIn) hint = m.avatarFallback
  return (
    <div
      role="group"
      aria-labelledby={labelId}
      aria-describedby={hintId}
      className="flex items-center gap-4"
    >
      <span className="rounded-panel bg-paper p-1.5 shadow-page">
        <CharacterPhoto sticker={avatar ?? standIn} size="page" />
      </span>
      <div className="flex min-w-0 flex-col gap-1.5">
        <span id={labelId} className="text-label text-muted">
          {m.avatar}
        </span>
        <span id={hintId} className="text-data text-muted">
          {hint}
        </span>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" aria-haspopup="dialog" onClick={() => setBegan(form.base)}>
            {m.chooseAvatar}
          </Button>
          {avatar && (
            <Button size="sm" variant="ghost" onClick={() => form.edit({ avatarStickerId: null })}>
              {m.clearAvatar}
            </Button>
          )}
        </div>
      </div>
      {began && (
        <StickerChoice
          title={m.picker.avatarTitle}
          hint={m.picker.avatarHint}
          max={1}
          initial={avatarIds(avatarStickerId)}
          confirmLabel={() => m.picker.useAvatar}
          onChoose={(ids) => form.edit({ avatarStickerId: ids[0] ?? null }, began)}
          onClose={() => setBegan(undefined)}
        />
      )}
    </div>
  )
}

function avatarIds(id: string | null) {
  if (id === null) return []
  return [id]
}
