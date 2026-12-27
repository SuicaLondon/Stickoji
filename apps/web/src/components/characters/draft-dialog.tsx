import { useRef } from 'react'
import { useEscape } from '../../hooks/app/use-escape'
import { useI18n } from '../../hooks/app/use-i18n'
import type { CharacterForm } from '../../hooks/characters/use-character-form'
import { useDraftCharacter, useDraftPreview } from '../../hooks/characters/use-characters'
import { useDraftError } from '../../hooks/characters/use-draft-error'
import { draftRequest, filledDraftFields } from '../../utils/characters/character-form'
import { formatMicros } from '../../utils/i18n/format'
import { ConfirmDialog } from '../ui/confirm-dialog'
import { Notice } from '../ui/notice'

// The paid step of an AI draft. The free estimate loads first, and the draft is generated only
// on an explicit confirmation, once: a second activation is ignored, the dialog stays open until
// the request answers, and nothing retries. It warns before replacing anything already typed,
// and the result only fills the form.
export function DraftDialog({
  form,
  open,
  onClose,
}: {
  form: CharacterForm
  open: boolean
  onClose: () => void
}) {
  const { messages, locale, t } = useI18n()
  const m = messages.characters.draft
  const draftError = useDraftError()
  const request = draftRequest(form.values)
  const preview = useDraftPreview(request, open)
  const generate = useDraftCharacter()
  const sending = useRef(false)
  const filled = filledDraftFields(form.values)
  // Chromium closes a dialog that keeps refusing Escape. The draft would then arrive in a form that
  // is being edited or saved.
  useEscape(open && generate.isPending, () => {})
  return (
    <ConfirmDialog
      open={open}
      title={t(m.confirmTitle, { name: request.name })}
      confirmLabel={m.confirm}
      busy={generate.isPending}
      holdOpen={generate.isPending}
      unavailable={preview.data === undefined}
      onConfirm={() => {
        // The busy state renders a moment after the click, so a quick second click waits here.
        if (sending.current) return
        sending.current = true
        // Callbacks given to `mutate` are skipped while SessionGate hides the page, and the draft
        // is paid for by then.
        generate
          .mutateAsync(request)
          .then(
            (result) => {
              form.applyDraft(result.draft, result.costMicros)
              onClose()
            },
            () => {}, // Shown as `generate.error`.
          )
          .finally(() => {
            sending.current = false
          })
      }}
      onClose={() => {
        // A draft still in flight keeps its answer, which fills the form when it arrives.
        if (!generate.isPending) generate.reset()
        onClose()
      }}
    >
      <p>{m.body}</p>
      {preview.isPending && <p>{messages.common.loading}</p>}
      {preview.data && (
        <p className="font-semibold text-ink">
          {t(m.estimate, {
            cost: formatMicros(preview.data.estimatedMicros, locale, messages.common.unknown),
          })}
        </p>
      )}
      {preview.error && <Notice tone="danger">{draftError(preview.error)}</Notice>}
      {filled.length > 0 && <Notice tone="warn">{m.replaces}</Notice>}
      {generate.error && <Notice tone="danger">{draftError(generate.error)}</Notice>}
    </ConfirmDialog>
  )
}
