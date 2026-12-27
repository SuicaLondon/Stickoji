import { useI18n } from '../../hooks/app/use-i18n'
import { useStickerChoice } from '../../hooks/sticker/use-sticker-choice'
import { Button } from '../ui/button'
import { Hint } from '../ui/hint'
import { Notice } from '../ui/notice'
import { RetryNotice } from '../ui/retry-notice'
import { SheetDialog } from '../ui/sheet-dialog'
import { ChoiceGroup } from './choice-group'
import { ChoiceToolbar } from './choice-toolbar'
import { ChoiceTray } from './choice-tray'

// Chooses stickers from the library by their IDs, for an avatar (one) or references (several).
// The stickers keep their own artwork: nothing is uploaded, cropped or copied. Clearing a choice
// happens in the form, so the confirmation always uses at least one sticker.
export function StickerChoice({
  title,
  hint,
  max,
  initial,
  confirmLabel,
  onChoose,
  onClose,
}: {
  title: string
  hint: string
  max: number
  initial: string[]
  confirmLabel: (count: number) => string
  onChoose: (ids: string[]) => void
  onClose: () => void
}) {
  const { messages, t } = useI18n()
  const m = messages.characters.picker
  const choice = useStickerChoice(initial, max)
  const single = max === 1
  let status: string | undefined
  if (!single) status = t(m.selected, { count: choice.selected.length, max })
  let role = 'group'
  if (single) role = 'radiogroup'
  return (
    <SheetDialog
      title={title}
      status={status}
      onClose={onClose}
      footer={(close) => (
        <>
          <ChoiceTray chosen={choice.chosen} onRemove={choice.remove} />
          <Button onClick={close}>{messages.common.cancel}</Button>
          <Button
            variant="primary"
            unavailable={choice.selected.length === 0}
            onClick={() => {
              // The same choice is no edit, which could undo one that was saved elsewhere.
              if (!choice.unchanged) onChoose(choice.selected)
              close()
            }}
          >
            {confirmLabel(choice.selected.length)}
          </Button>
        </>
      )}
    >
      <Hint>{hint}</Hint>
      <ChoiceToolbar
        filter={choice.filter}
        collections={choice.collections}
        sets={choice.sets}
        onChange={choice.setFilter}
      />
      {choice.failed && <RetryNotice query={choice.failed} />}
      {!choice.loaded && !choice.failed && <Notice>{messages.common.loading}</Notice>}
      {choice.loaded && choice.groups.length === 0 && (
        <Hint tone="faint" className="py-4">
          {m.noMatch}
        </Hint>
      )}
      <div role={role} aria-label={title} className="flex flex-col gap-4">
        {choice.groups.map((group) => (
          <ChoiceGroup
            key={group.key}
            group={group}
            single={single}
            selected={choice.selected}
            full={choice.full}
            onToggle={choice.toggle}
          />
        ))}
      </div>
    </SheetDialog>
  )
}
