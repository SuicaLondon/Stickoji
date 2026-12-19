import { useI18n } from '../../hooks/app/use-i18n'
import type { CharacterForm } from '../../hooks/characters/use-character-form'
import { ButtonLink } from '../ui/button-link'
import { Button } from '../ui/button'
import { DeleteCharacter } from './delete-character'

// Saving and leaving at the end of the form. Delete stands apart on the other side, or on its own
// row below them on a phone, as danger always does. Leaving with changes says that it discards
// them, and Save waits while a field also changed elsewhere.
export function EditorFooter({ form }: { form: CharacterForm }) {
  const { messages } = useI18n()
  const m = messages.characters
  let leaveLabel = messages.common.cancel
  if (form.dirty) leaveLabel = m.discard
  let saveLabel = m.saveNew
  if (form.character) saveLabel = m.saveEdit
  let waiting: string | undefined
  if (form.clashes.length > 0) waiting = m.conflict.waiting
  return (
    <div className="flex flex-wrap items-center gap-2 max-sm:*:grow">
      {form.character && (
        <span className="flex max-sm:order-last max-sm:mt-4 max-sm:w-full max-sm:*:grow">
          <DeleteCharacter character={form.character} />
        </span>
      )}
      <span className="flex-1 max-sm:hidden" />
      <ButtonLink href={form.back}>{leaveLabel}</ButtonLink>
      <Button
        type="submit"
        variant="primary"
        disabled={!form.named || (form.character !== undefined && !form.dirty)}
        unavailable={waiting !== undefined}
        title={waiting}
        busy={form.saving}
        busyLabel={messages.common.saving}
      >
        {saveLabel}
      </Button>
    </div>
  )
}
