import { useI18n } from '../../hooks/app/use-i18n'
import type { SetGroup } from '../../utils/library/library-groups'
import { GroupHeader } from '../ui/group-header'
import { ChoiceTile } from './choice-tile'

// One sticker set of the choice, or the stickers outside every set, under the head every group
// of stickers shares. When the choice is full, only chosen stickers can still be pressed, to let
// them go.
export function ChoiceGroup({
  group,
  single,
  selected,
  full,
  onToggle,
}: {
  group: SetGroup
  single: boolean
  selected: string[]
  full: boolean
  onToggle: (id: string) => void
}) {
  const { messages, t } = useI18n()
  const name = group.set?.name ?? messages.library.independent
  return (
    <section className="flex flex-col gap-2">
      <GroupHeader
        title={<h3 className="text-title break-words">{name}</h3>}
        facts={t(messages.characters.stickers, { count: group.stickers.length })}
      />
      <ul className="grid grid-cols-results gap-x-2 gap-y-1.5">
        {group.stickers.map((sticker) => {
          const checked = selected.includes(sticker.id)
          return (
            <ChoiceTile
              key={sticker.id}
              sticker={sticker}
              single={single}
              checked={checked}
              unavailable={full && !checked}
              reason={reasonFor(full && !checked, messages.characters.picker.full)}
              onToggle={() => onToggle(sticker.id)}
            />
          )
        })}
      </ul>
    </section>
  )
}

function reasonFor(unavailable: boolean, reason: string) {
  if (unavailable) return reason
  return undefined
}
