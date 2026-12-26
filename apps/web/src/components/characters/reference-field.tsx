import { X } from 'lucide-react'
import { useId, useState } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import type { CharacterForm } from '../../hooks/characters/use-character-form'
import { useStickerMap } from '../../hooks/sticker/use-stickers'
import { limits } from '../../utils/characters/character-form'
import { catalogCode } from '../../utils/sticker/catalog-code'
import { StickerChoice } from '../sticker/sticker-choice'
import { StickerThumb } from '../sticker/sticker-thumb'
import { Button } from '../ui/button'

export function ReferenceField({ form }: { form: CharacterForm }) {
  const { messages, t } = useI18n()
  const m = messages.characters
  const labelId = useId()
  const hintId = useId()
  const stickers = useStickerMap()
  // The form's base when the picker opened, which a choice there builds on.
  const [began, setBegan] = useState<CharacterForm['base']>()
  const ids = form.values.referenceStickerIds
  const references = ids.flatMap((id) => stickers.get(id) ?? [])
  return (
    <div
      role="group"
      aria-labelledby={labelId}
      aria-describedby={hintId}
      className="flex flex-col gap-2"
    >
      <div className="flex items-baseline justify-between gap-2">
        <span id={labelId} className="text-label text-muted">
          {m.references}
        </span>
        <span className="font-mono text-data text-muted">
          {t(m.referenceCount, { count: ids.length })}
        </span>
      </div>
      {references.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {references.map((sticker) => {
            const label = t(m.picker.remove, { code: catalogCode(sticker.digest) })
            let title = label
            if (form.saving) title = messages.common.saving
            return (
              <li key={sticker.id} className="relative flex">
                <StickerThumb art={sticker} size="lg" label={catalogCode(sticker.digest)} />
                <button
                  type="button"
                  aria-label={label}
                  title={title}
                  onClick={() =>
                    form.edit({ referenceStickerIds: ids.filter((id) => id !== sticker.id) })
                  }
                  className="absolute -top-1.5 -right-1.5 flex size-6 items-center justify-center rounded-full border border-line-strong bg-paper text-muted shadow-page hover:text-ink in-aria-disabled:cursor-not-allowed in-aria-disabled:opacity-60"
                >
                  <X aria-hidden className="size-3.5" />
                </button>
              </li>
            )
          })}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button size="sm" aria-haspopup="dialog" onClick={() => setBegan(form.base)}>
          {m.chooseReferences}
        </Button>
        <span id={hintId} className="text-data text-muted">
          {m.referencesHint}
        </span>
      </div>
      {began && (
        <StickerChoice
          title={m.picker.referencesTitle}
          hint={m.picker.referencesHint}
          max={limits.references}
          initial={ids}
          confirmLabel={(count) => t(m.picker.useReferences, { count })}
          onChoose={(chosen) => form.edit({ referenceStickerIds: chosen.toSorted() }, began)}
          onClose={() => setBegan(undefined)}
        />
      )}
    </div>
  )
}
