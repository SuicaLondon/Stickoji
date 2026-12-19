import { useErrorMessage } from '../../hooks/app/use-error-message'
import { useI18n } from '../../hooks/app/use-i18n'
import type { CharacterForm } from '../../hooks/characters/use-character-form'
import type { Character } from '../../types/api'
import { Button } from '../ui/button'
import { Notice } from '../ui/notice'

// A new profile saved while the link to the sticker it was started from failed. The profile
// stays saved; only the link is tried again, or left out. Focus moves to the retry, since the
// form's own buttons have gone. On a phone the buttons take their own row under the message.
export function UnlinkedNotice({
  form,
  saved,
  code,
}: {
  form: CharacterForm
  saved: Character
  code: string
}) {
  const { messages, t } = useI18n()
  const errorMessage = useErrorMessage()
  const m = messages.characters.originLink
  return (
    <Notice
      tone="danger"
      className="flex-wrap"
      action={
        <span className="flex shrink-0 flex-wrap gap-1.5 max-sm:w-full max-sm:justify-end">
          <Button size="sm" autoFocus busy={form.linking} onClick={form.linkAgain}>
            {m.again}
          </Button>
          <Button size="sm" variant="ghost" onClick={form.skipLink}>
            {m.skip}
          </Button>
        </span>
      }
    >
      {t(m.failed, { name: saved.name, code })}
      {form.linkError && <> {errorMessage(form.linkError)}</>}
    </Notice>
  )
}
