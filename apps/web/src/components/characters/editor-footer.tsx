import { useI18n } from '../../hooks/app/use-i18n'
import { leaveFor } from '../../hooks/app/use-unsaved'
import type { CharacterForm } from '../../hooks/characters/use-character-form'
import { Button } from '../ui/button'
import { Hint } from '../ui/hint'
import { DeleteCharacter } from './delete-character'

// Saving and leaving at the end of the form. Delete stands apart on the other side, or on its own
// row below them on a phone, as danger always does. Leaving with changes says that it discards
// them. Save waits while a field also changed elsewhere, or an alias is typed but not added.
export function EditorFooter({ form }: { form: CharacterForm }) {
  const { messages } = useI18n()
  const m = messages.characters
  let leaveLabel = messages.common.cancel
  if (form.unsaved) leaveLabel = m.discard
  let saveLabel = m.saveNew
  if (form.character) saveLabel = m.saveEdit
  let waiting: string | undefined
  if (form.clashes.length > 0) waiting = m.conflict.waiting
  if (form.aliasLeft) waiting = m.aliasNotAdded
  // With nothing to save the button is disabled, but not while a save ends, since that would drop
  // the focus, and not after an error, since the edits may be saved and only the answer lost.
  const unchanged = form.character && !form.unsaved && !form.saving && !form.error
  return (
    <div className="flex flex-wrap items-center gap-2 max-sm:*:grow">
      {form.character && (
        <span className="flex max-sm:order-last max-sm:mt-4 max-sm:w-full max-sm:*:grow">
          <DeleteCharacter character={form.character} onAccepted={form.settle} />
        </span>
      )}
      {form.aliasLeft && (
        <Hint tone="warn" className="min-w-0 flex-1 basis-64">
          {m.aliasNotAdded}
        </Hint>
      )}
      {!form.aliasLeft && <span className="flex-1 max-sm:hidden" />}
      <Button onClick={() => leaveFor(form.back)}>{leaveLabel}</Button>
      <Button
        type="submit"
        variant="primary"
        disabled={!form.named || unchanged}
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
