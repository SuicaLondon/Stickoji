import { useState } from 'react'
import { useErrorMessage } from '../../hooks/app/use-error-message'
import { useI18n } from '../../hooks/app/use-i18n'
import { useBindStickers } from '../../hooks/characters/use-characters'
import type { Character } from '../../types/api'
import type { Appearance } from '../../utils/characters/character-entries'
import { toggled } from '../../utils/shared/list'
import { ChoiceTile } from '../sticker/choice-tile'
import { Button } from '../ui/button'
import { Hint } from '../ui/hint'
import { Notice } from '../ui/notice'
import { SheetDialog } from '../ui/sheet-dialog'

// Nothing is chosen at first, so the removal always names the stickers it changes. Each one gets
// a manual exclusion, which survives reanalysis and can be undone from the sticker or the
// profile, so the confirmation is the ordinary one rather than the danger style.
export function RemoveStickersDialog({
  character,
  appearances,
  onDone,
  onClose,
}: {
  character: Character
  appearances: Appearance[]
  onDone?: (count: number) => void
  onClose: () => void
}) {
  const { messages, t } = useI18n()
  const errorMessage = useErrorMessage()
  const m = messages.characters.remove
  const [selected, setSelected] = useState<string[]>([])
  const bind = useBindStickers()
  const ids = appearances.map((appearance) => appearance.sticker.id)
  const title = t(m.title, { name: character.name })
  return (
    <SheetDialog
      title={title}
      width="md"
      status={t(messages.characters.picker.selected, {
        count: selected.length,
        max: appearances.length,
      })}
      onClose={onClose}
      footer={(close) => (
        <>
          <Button onClick={close}>{messages.common.cancel}</Button>
          <Button
            variant="primary"
            busy={bind.isPending}
            unavailable={selected.length === 0}
            onClick={() =>
              bind.mutate(
                { characterId: character.id, stickerIds: selected, mode: 'exclude' },
                {
                  onSuccess: () => {
                    onDone?.(selected.length)
                    close()
                  },
                },
              )
            }
          >
            {t(m.confirm, { count: selected.length })}
          </Button>
        </>
      )}
    >
      <Hint>{t(m.body, { name: character.name })}</Hint>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => setSelected(ids)}>
          {m.selectAll}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setSelected([])}>
          {m.clear}
        </Button>
      </div>
      {bind.error && <Notice tone="danger">{errorMessage(bind.error)}</Notice>}
      <ul role="group" aria-label={title} className="grid grid-cols-results gap-x-2 gap-y-1.5">
        {appearances.map(({ sticker }) => (
          <ChoiceTile
            key={sticker.id}
            sticker={sticker}
            single={false}
            checked={selected.includes(sticker.id)}
            onToggle={() => setSelected((current) => toggled(current, sticker.id))}
          />
        ))}
      </ul>
    </SheetDialog>
  )
}
