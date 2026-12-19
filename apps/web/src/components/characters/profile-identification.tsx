import { ContactRound } from 'lucide-react'
import { useId } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import { routeHref } from '../../hooks/app/use-route'
import type { CharacterEntry } from '../../utils/characters/character-entries'
import { catalogCode } from '../../utils/sticker/catalog-code'
import { StickerThumb } from '../sticker/sticker-thumb'
import { Detail } from '../ui/detail'
import { Hint } from '../ui/hint'
import { Panel } from '../ui/panel'

export function ProfileIdentification({ entry }: { entry: CharacterEntry }) {
  const { messages, t } = useI18n()
  const m = messages.characters
  const headingId = useId()
  const { character, references } = entry
  return (
    <Panel as="section" aria-labelledby={headingId} className="flex flex-col gap-4 p-5">
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className="flex items-center gap-2 font-display text-title">
          <ContactRound aria-hidden className="size-4 text-muted" />
          {m.identification}
        </h2>
        <Hint>{m.identificationHint}</Hint>
      </div>
      <Detail label={m.visualFeatures}>
        {character.visualFeatures && (
          <p className="text-body break-words whitespace-pre-line">{character.visualFeatures}</p>
        )}
        {!character.visualFeatures && <p className="text-body text-muted">{m.noVisualFeatures}</p>}
      </Detail>
      <Detail label={`${m.references} · ${t(m.referenceCount, { count: references.length })}`}>
        {references.length === 0 && <p className="text-body text-muted">{m.noReferences}</p>}
        {references.length > 0 && (
          <ul className="mt-1 flex flex-wrap gap-2">
            {references.map((sticker) => (
              <li key={sticker.id}>
                <a
                  href={routeHref('library', { sticker: sticker.id })}
                  title={catalogCode(sticker.digest)}
                  className="group flex rounded-control"
                >
                  <StickerThumb art={sticker} size="lg" label={catalogCode(sticker.digest)} />
                </a>
              </li>
            ))}
          </ul>
        )}
      </Detail>
    </Panel>
  )
}
