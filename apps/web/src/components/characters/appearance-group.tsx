import { useId, type ReactNode } from 'react'
import type { BindStickers } from '../../hooks/characters/use-characters'
import type { Character } from '../../types/api'
import type { Appearance } from '../../utils/characters/character-entries'
import { GroupHeader } from '../ui/group-header'
import { AppearanceTile } from './appearance-tile'

// The character's stickers from one sticker set, or another group such as its removed stickers,
// under the head every group of stickers shares: its name over how many there are.
export function AppearanceGroup({
  title,
  facts,
  appearances,
  character,
  bind,
}: {
  title: string
  facts: ReactNode
  appearances: Appearance[]
  character: Character
  bind: BindStickers
}) {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <GroupHeader
        title={
          <h3 id={headingId} className="text-title break-words">
            {title}
          </h3>
        }
        facts={facts}
      />
      <ul className="grid grid-cols-results gap-x-2 gap-y-1">
        {appearances.map((appearance) => (
          <AppearanceTile
            key={appearance.sticker.id}
            appearance={appearance}
            character={character}
            bind={bind}
          />
        ))}
      </ul>
    </section>
  )
}
