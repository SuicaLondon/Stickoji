import { CircleHelp } from 'lucide-react'
import { canEditCatalog } from '../../dashboard'
import { useI18n } from '../../hooks/app/use-i18n'
import type { StickerCharacters } from '../../hooks/characters/use-sticker-characters'
import type { Sticker, Unidentified } from '../../types/api'
import { formatList } from '../../utils/i18n/format'
import { Button } from '../ui/button'

// Subjects the current analysis saw but could not match to a character. Nothing is created for
// them: link a character or create one below, mark this analysis reviewed, or leave it for later.
export function UnidentifiedSubjects({
  sticker,
  unresolved,
  state,
}: {
  sticker: Sticker
  unresolved: Unidentified
  state: StickerCharacters
}) {
  const { messages, locale, t } = useI18n()
  const m = messages.inspector
  const subjects = formatList(
    unresolved.subjects.map((subject) => `“${subject}”`),
    locale,
  )
  return (
    <div className="flex flex-col gap-2 rounded-slot border border-warn/30 bg-warn-soft p-3 text-small">
      <p className="flex items-center gap-1.5 font-bold text-warn">
        <CircleHelp aria-hidden className="size-4 shrink-0" />
        {m.subjectsTitle}
      </p>
      <p className="text-ink">{t(m.subjects, { subjects })}</p>
      {canEditCatalog && <p className="text-muted">{m.subjectsHint}</p>}
      <Button
        size="sm"
        disabled={!canEditCatalog}
        busy={state.review.isPending}
        onClick={() =>
          state.review.mutate({ stickerId: sticker.id, revisionId: unresolved.revisionId })
        }
        className="self-start"
      >
        {m.markReviewed}
      </Button>
    </div>
  )
}
