import { useI18n } from '../../hooks/app/use-i18n'
import type { CharacterForm } from '../../hooks/characters/use-character-form'
import type { CharacterField } from '../../utils/characters/character-form'
import { formatList } from '../../utils/i18n/format'
import { Button } from '../ui/button'
import { Notice } from '../ui/notice'

// Fields this form changed that were also saved somewhere else since it opened, such as in
// another tab. Saving would replace that change, so the admin keeps one version first. On a
// phone the buttons take their own row under the message.
export function EditConflict({ form }: { form: CharacterForm }) {
  const { messages, locale, t } = useI18n()
  const m = messages.characters
  if (form.clashes.length === 0) return null
  const labels: Record<CharacterField, string> = {
    name: m.name,
    aliases: m.aliases,
    species: m.species,
    description: m.description,
    visualFeatures: m.visualFeatures,
    avatarStickerId: m.avatar,
    referenceStickerIds: m.references,
    collectionIds: m.collections,
  }
  const fields = formatList(
    form.clashes.map((field) => labels[field]),
    locale,
  )
  return (
    <Notice
      tone="warn"
      className="flex-wrap"
      action={
        <span className="flex shrink-0 flex-wrap gap-1.5 max-sm:w-full max-sm:justify-end">
          <Button size="sm" busy={form.saving} onClick={form.keepMine}>
            {m.conflict.keepMine}
          </Button>
          <Button size="sm" onClick={form.takeSaved}>
            {m.conflict.takeSaved}
          </Button>
        </span>
      }
    >
      {t(m.conflict.body, { fields })}
    </Notice>
  )
}
