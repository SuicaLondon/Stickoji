import { useId } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import type { CharacterForm } from '../../hooks/characters/use-character-form'
import type { Collection } from '../../types/api'
import { limits } from '../../utils/characters/character-form'
import { Field } from '../ui/field'
import { Input } from '../ui/input'
import { Panel } from '../ui/panel'
import { Textarea } from '../ui/textarea'
import { AliasField } from './alias-field'
import { AvatarField } from './avatar-field'
import { CollectionChoice } from './collection-choice'

// Who the character is for people: its avatar, names, species, story and collections. Only the
// name is required.
export function EditorProfile({
  form,
  collections,
}: {
  form: CharacterForm
  collections: Collection[]
}) {
  const { messages } = useI18n()
  const m = messages.characters
  const headingId = useId()
  return (
    <Panel as="section" aria-labelledby={headingId} className="flex min-w-0 flex-col gap-4 p-5">
      <h2 id={headingId} className="font-display text-title">
        {m.profile}
      </h2>
      <AvatarField form={form} />
      <Field label={m.name}>
        {() => (
          <Input
            required
            value={form.values.name}
            maxLength={limits.name}
            autoComplete="off"
            readOnly={form.saving}
            onChange={(event) => form.edit({ name: event.target.value })}
            className="font-display text-title"
          />
        )}
      </Field>
      <AliasField form={form} />
      <Field label={m.species}>
        {() => (
          <Input
            value={form.values.species}
            maxLength={limits.species}
            placeholder={m.speciesPlaceholder}
            autoComplete="off"
            readOnly={form.saving}
            onChange={(event) => form.edit({ species: event.target.value })}
          />
        )}
      </Field>
      <Field label={m.description} hint={m.descriptionHint}>
        {(describedBy) => (
          <Textarea
            aria-describedby={describedBy}
            rows={4}
            value={form.values.description}
            maxLength={limits.description}
            readOnly={form.saving}
            onChange={(event) => form.edit({ description: event.target.value })}
          />
        )}
      </Field>
      <CollectionChoice form={form} collections={collections} />
    </Panel>
  )
}
