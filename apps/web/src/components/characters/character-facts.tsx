import { useI18n } from '../../hooks/app/use-i18n'
import type { CharacterEntry } from '../../utils/characters/character-entries'

// How many stickers show the character and how many sticker sets those come from. The sticker
// count announces itself, since removing a sticker on the page moves it.
export function CharacterFacts({ entry }: { entry: CharacterEntry }) {
  const { messages, t } = useI18n()
  const m = messages.characters
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-small text-muted">
      <span role="status">{t(m.stickers, { count: entry.linked.length })}</span>
      <span>{t(m.sets, { count: entry.setCount })}</span>
    </span>
  )
}
