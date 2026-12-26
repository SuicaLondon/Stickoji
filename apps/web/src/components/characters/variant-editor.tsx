import { useState } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import { useErrorMessage } from '../../hooks/app/use-error-message'
import { useVariantForm } from '../../hooks/characters/use-variant-form'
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
import { EditConflict } from './edit-conflict'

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
  const stickers = useStickerMap()
  let variant: Variant | undefined
  if (initial !== 'new') variant = initial
  const form = useVariantForm(characterId, variant, onClose)
  const avatar = form.values.avatarStickerId ?? ''
  // The form's base when the picker opened, which a choice there builds on.
  const [began, setBegan] = useState<typeof form.base>()
  let waiting: string | undefined
  if (form.clashes.length > 0) waiting = c.conflict.waiting
  let saving: string | undefined
  if (form.saving) saving = common.saving
  return (
    <>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          form.submit()
        }}
        className="grid min-w-0 gap-4 rounded-panel bg-sunken p-4 sm:grid-cols-2"
      >
        <Field label={c.name}>
          {() => (
            <Input
              name="name"
              required
              maxLength={limits.name}
              value={form.values.name}
              readOnly={form.saving}
              onChange={(event) => form.edit({ name: event.target.value })}
            />
          )}
        </Field>
        <Field label={c.aliases} hint={m.aliasHint}>
          {(hint) => (
            <Input
              name="aliases"
              aria-describedby={hint}
              value={form.values.aliases}
              readOnly={form.saving}
              onChange={(event) => form.edit({ aliases: event.target.value })}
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
                value={form.values.visualFeatures}
                readOnly={form.saving}
                onChange={(event) => form.edit({ visualFeatures: event.target.value })}
              />
            )}
          </Field>
        </div>
        <label className="flex items-center gap-2 text-body sm:col-span-2">
          <input
            type="checkbox"
            name="costume"
            checked={form.values.costume}
            aria-disabled={form.saving || undefined}
            title={saving}
            onChange={(event) => form.edit({ costume: event.target.checked })}
            className="aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
          />
          {m.costume}
        </label>
        <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
          <CharacterPhoto size="row" sticker={stickers.get(avatar)} />
          <Button
            size="sm"
            unavailable={form.saving}
            title={saving}
            onClick={() => setBegan(form.base)}
          >
            {c.chooseAvatar}
          </Button>
          {avatar && (
            <Button
              size="sm"
              variant="ghost"
              unavailable={form.saving}
              title={saving}
              onClick={() => form.edit({ avatarStickerId: null })}
            >
              {c.clearAvatar}
            </Button>
          )}
          <p className="text-data text-muted">{m.preview}</p>
        </div>
        {form.error && <Notice tone="danger">{errorMessage(form.error)}</Notice>}
        <EditConflict
          form={form}
          labels={{
            name: c.name,
            aliases: c.aliases,
            visualFeatures: c.visualFeatures,
            costume: m.costume,
            avatarStickerId: c.avatar,
          }}
          className="sm:col-span-2"
        />
        <div className="flex flex-wrap items-center justify-end gap-2 sm:col-span-2">
          {initial !== 'new' && (
            <Button
              size="sm"
              className="mr-auto"
              variant="danger"
              unavailable={form.saving}
              title={saving}
              onClick={() => onDelete(initial)}
            >
              {m.remove}
            </Button>
          )}
          <Button variant="ghost" unavailable={form.saving} title={saving} onClick={onClose}>
            {common.cancel}
          </Button>
          <Button
            type="submit"
            variant="primary"
            unavailable={waiting !== undefined}
            title={waiting}
            busy={form.saving}
            busyLabel={common.saving}
          >
            {common.save}
          </Button>
        </div>
      </form>
      {began && (
        <StickerChoice
          title={c.picker.avatarTitle}
          hint={m.preview}
          max={1}
          initial={[avatar].filter(Boolean)}
          confirmLabel={() => c.picker.useAvatar}
          onChoose={(ids) => form.edit({ avatarStickerId: ids[0] ?? null }, began)}
          onClose={() => setBegan(undefined)}
        />
      )}
    </>
  )
}
