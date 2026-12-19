import { useI18n } from '../../hooks/app/use-i18n'
import { useCharacterCatalog } from '../../hooks/characters/use-character-catalog'
import type { Sticker } from '../../types/api'
import { stickerIdentities } from '../../utils/characters/sticker-identities'
import { TagChip } from '../sticker/tag-chip'
import { Detail } from '../ui/detail'
import { EmptyValue } from '../ui/empty-value'
import { Hint } from '../ui/hint'

// What a review never changes: the admin's manual tags and their own character links. Only the
// generated fields above are compared and published.
export function KeptFacts({ sticker }: { sticker: Sticker }) {
  const { messages } = useI18n()
  const r = messages.review
  const m = messages.inspector
  const catalog = useCharacterCatalog()
  const links = stickerIdentities(sticker.id, catalog.entries ?? [], catalog.bindings).filter(
    (identity) => identity.state !== 'inferred',
  )
  return (
    <section
      aria-label={r.kept}
      className="flex flex-col gap-2.5 rounded-control bg-canvas px-3 py-2.5 text-small"
    >
      <div>
        <h4 className="font-bold">{r.kept}</h4>
        <Hint size="data">{r.keptHint}</Hint>
      </div>
      <Detail label={m.manualTags}>
        {sticker.manual_tags.length === 0 && <EmptyValue>{messages.common.none}</EmptyValue>}
        {sticker.manual_tags.length > 0 && (
          <span className="mt-1 flex flex-wrap gap-1">
            {sticker.manual_tags.map((tag) => (
              <TagChip key={tag} tag={tag} kind="manual" />
            ))}
          </span>
        )}
      </Detail>
      <Detail label={r.yourLinks}>
        {links.length === 0 && <EmptyValue>{messages.common.none}</EmptyValue>}
        {links.length > 0 && (
          <ul>
            {links.map((identity) => (
              <li key={identity.entry.character.id}>
                <span className="font-semibold">{identity.entry.character.name}</span>
                <span className="text-muted"> · {m.states[identity.state]}</span>
              </li>
            ))}
          </ul>
        )}
      </Detail>
    </section>
  )
}
