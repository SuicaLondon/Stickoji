import { useId, useState } from 'react'
import { canEditCatalog } from '../../dashboard'
import { useErrorMessage } from '../../hooks/app/use-error-message'
import { useI18n } from '../../hooks/app/use-i18n'
import { useBindStickers } from '../../hooks/characters/use-characters'
import type { CharacterEntry } from '../../utils/characters/character-entries'
import { Hint } from '../ui/hint'
import { Notice } from '../ui/notice'
import { Panel } from '../ui/panel'
import { AppearanceGroup } from './appearance-group'
import { RemoveStickers } from './remove-stickers'

// Every sticker that shows the character, by the sticker set it comes from. The sets are never
// managed by hand: they follow from the stickers. Removed stickers close the list.
export function ProfileStickers({ entry }: { entry: CharacterEntry }) {
  const { messages, t } = useI18n()
  const errorMessage = useErrorMessage()
  const m = messages.characters
  const headingId = useId()
  const bind = useBindStickers()
  const [removed, setRemoved] = useState<number>()
  const { character, linked, excluded, sets } = entry
  return (
    <Panel as="section" aria-labelledby={headingId} className="flex flex-col gap-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 id={headingId} className="mr-auto font-display text-title">
          {m.stickersTitle}
        </h2>
        {canEditCatalog && linked.length > 0 && (
          <RemoveStickers character={character} appearances={linked} onDone={setRemoved} />
        )}
      </div>
      {removed !== undefined && <Notice tone="ok">{t(m.remove.done, { count: removed })}</Notice>}
      {bind.error && <Notice tone="danger">{errorMessage(bind.error)}</Notice>}
      {linked.length === 0 && <Hint>{t(m.noStickers, { name: character.name })}</Hint>}
      {sets.map((group) => (
        <AppearanceGroup
          key={group.key}
          title={group.set?.name ?? messages.library.independent}
          facts={t(m.stickers, { count: group.appearances.length })}
          appearances={group.appearances}
          character={character}
          bind={bind}
        />
      ))}
      {excluded.length > 0 && (
        <AppearanceGroup
          title={messages.inspector.states.excluded}
          facts={t(m.stickers, { count: excluded.length })}
          appearances={excluded}
          character={character}
          bind={bind}
        />
      )}
    </Panel>
  )
}
