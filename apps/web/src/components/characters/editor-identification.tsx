import { ContactRound } from 'lucide-react'
import { useId } from 'react'
import { useAccess } from '../../hooks/app/use-access'
import { useI18n } from '../../hooks/app/use-i18n'
import type { CharacterForm } from '../../hooks/characters/use-character-form'
import { limits } from '../../utils/characters/character-form'
import { Field } from '../ui/field'
import { Hint } from '../ui/hint'
import { Panel } from '../ui/panel'
import { Textarea } from '../ui/textarea'
import { DraftWell } from './draft-well'
import { ReferenceField } from './reference-field'

export function EditorIdentification({ form }: { form: CharacterForm }) {
  const { canUseAiSearchAndDrafts } = useAccess()
  const { messages } = useI18n()
  const m = messages.characters
  const headingId = useId()
  return (
    <Panel as="section" aria-labelledby={headingId} className="flex min-w-0 flex-col gap-4 p-5">
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className="flex items-center gap-2 font-display text-title">
          <ContactRound aria-hidden className="size-4 text-muted" />
          {m.identification}
        </h2>
        <Hint>{m.identificationHint}</Hint>
      </div>
      {canUseAiSearchAndDrafts && form.character === undefined && <DraftWell form={form} />}
      <Field label={m.visualFeatures} hint={m.visualFeaturesHint}>
        {(describedBy) => (
          <Textarea
            aria-describedby={describedBy}
            rows={4}
            value={form.values.visualFeatures}
            maxLength={limits.visualFeatures}
            readOnly={form.saving}
            onChange={(event) => form.edit({ visualFeatures: event.target.value })}
          />
        )}
      </Field>
      <ReferenceField form={form} />
    </Panel>
  )
}
