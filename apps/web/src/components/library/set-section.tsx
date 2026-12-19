import { useId, type ReactNode } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import type { CharacterEntry } from '../../utils/characters/character-entries'
import { charactersOn } from '../../utils/library/group-characters'
import type { AnalysisScope } from '../../utils/queue/analysis-counts'
import type { SetGroup } from '../../utils/library/library-groups'
import { StartAnalysis } from '../queue/start-analysis'
import { GroupHeader } from '../ui/group-header'
import { SetCharacters } from './set-characters'
import { StickerFacts } from './sticker-facts'
import { StickerGrid, type TileContext } from './sticker-grid'

// The second level of the library: one sticker set on a collection page, or its independent
// stickers, with the characters on them and the tiles that name it.
export function SetSection({
  group,
  tiles,
  characters,
}: {
  group: SetGroup
  tiles: TileContext
  characters: CharacterEntry[]
}) {
  const { messages } = useI18n()
  const id = useId()
  const { analysis } = tiles
  let name = messages.library.independent
  let action: ReactNode
  if (group.set) {
    name = group.set.name
    const scope: AnalysisScope = { type: 'set', id: group.set.id }
    action = <StartAnalysis scope={scope} name={name} counts={analysis.countsOf(scope)} />
  }
  return (
    <div className="flex flex-col gap-3 py-4">
      <GroupHeader
        title={
          <h3 id={id} className="text-title break-words">
            {name}
          </h3>
        }
        facts={<StickerFacts stickers={group.stickers} analysis={analysis} />}
        characters={
          <SetCharacters name={name} characters={charactersOn(characters, group.stickers)} />
        }
      >
        {action}
      </GroupHeader>
      <StickerGrid labelledBy={id} stickers={group.stickers} {...tiles} />
    </div>
  )
}
