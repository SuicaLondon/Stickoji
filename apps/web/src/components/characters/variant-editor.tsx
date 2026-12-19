import { useState, type FormEvent } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import { useErrorMessage } from '../../hooks/app/use-error-message'
import { useSaveVariant } from '../../hooks/characters/use-characters'
import { useStickerMap } from '../../hooks/sticker/use-stickers'
import type { Variant } from '../../types/api'
import { limits } from '../../utils/characters/character-form'
import { StickerChoice } from '../sticker/sticker-choice'
import { Button } from '../ui/button'
import { Field } from '../ui/field'
import { Input } from '../ui/input'
import { Notice } from '../ui/notice'
import { Textarea } from '../ui/textarea'
import { CharacterPhoto } from './character-photo'

type Props = {
  characterId: string
  initial: Variant | 'new'
  onClose: () => void
  onDelete: (v: Variant) => void
}
export function VariantEditor({ characterId, initial, onClose, onDelete }: Props) {
  const { messages } = useI18n()
  const { variants: m, characters: c, common } = messages
  const errorMessage = useErrorMessage()
  const save = useSaveVariant()
  const stickers = useStickerMap()
  let variant: Variant | undefined
  if (initial !== 'new') variant = initial
  const [avatar, setAvatar] = useState(variant?.avatarStickerId ?? '')
  const [choosing, setChoosing] = useState(false)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (save.isPending) return
    const data = new FormData(event.currentTarget)
    const text = (key: string) => String(data.get(key) ?? '').trim()
    const aliases = [
      ...new Set(
        text('aliases')
          .split(/[,，]/u)
          .map((a) => a.trim())
          .filter(Boolean),
      ),
    ]
    save.mutate(
      {
        characterId,
        id: variant?.id,
        name: text('name'),
        aliases,
        visualFeatures: text('visualFeatures'),
        avatarStickerId: avatar || null,
        costume: data.has('costume'),
      },
      { onSuccess: onClose },
    )
  }
  return (
    <>
      <form
        onSubmit={submit}
        className="grid min-w-0 gap-4 rounded-panel bg-sunken p-4 sm:grid-cols-2"
      >
        <Field label={c.name}>
          {() => (
            <Input name="name" required maxLength={limits.name} defaultValue={variant?.name} />
          )}
        </Field>
        <Field label={c.aliases} hint={m.aliasHint}>
          {(hint) => (
            <Input
              name="aliases"
              aria-describedby={hint}
              defaultValue={variant?.aliases.join(', ')}
            />
          )}
        </Field>
        <div className="sm:col-span-2">
          <Field label={c.visualFeatures} hint={m.features}>
            {(hint) => (
              <Textarea
                name="visualFeatures"
                aria-describedby={hint}
                required
                rows={3}
                maxLength={limits.visualFeatures}
                defaultValue={variant?.visualFeatures}
              />
            )}
          </Field>
        </div>
        <label className="flex items-center gap-2 text-body sm:col-span-2">
          <input type="checkbox" name="costume" defaultChecked={variant?.costume} />
          {m.costume}
        </label>
        <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
          <CharacterPhoto size="row" sticker={stickers.get(avatar)} />
          <Button size="sm" onClick={() => setChoosing(true)}>
            {c.chooseAvatar}
          </Button>
          {avatar && (
            <Button size="sm" variant="ghost" onClick={() => setAvatar('')}>
              {c.clearAvatar}
            </Button>
          )}
          <p className="text-data text-muted">{m.preview}</p>
        </div>
        {save.error && <Notice tone="danger">{errorMessage(save.error)}</Notice>}
        <div className="flex flex-wrap items-center justify-end gap-2 sm:col-span-2">
          {initial !== 'new' && (
            <Button
              size="sm"
              className="mr-auto"
              variant="danger"
              disabled={save.isPending}
              onClick={() => onDelete(initial)}
            >
              {m.remove}
            </Button>
          )}
          <Button variant="ghost" disabled={save.isPending} onClick={onClose}>
            {common.cancel}
          </Button>
          <Button type="submit" variant="primary" busy={save.isPending} busyLabel={common.saving}>
            {common.save}
          </Button>
        </div>
      </form>
      {choosing && (
        <StickerChoice
          title={c.picker.avatarTitle}
          hint={m.preview}
          max={1}
          initial={[avatar].filter(Boolean)}
          confirmLabel={() => c.picker.useAvatar}
          onChoose={(ids) => setAvatar(ids[0] ?? '')}
          onClose={() => setChoosing(false)}
        />
      )}
    </>
  )
}
