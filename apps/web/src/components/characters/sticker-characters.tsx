import { ApiError } from '../../api/client'
import { canEditCatalog } from '../../dashboard'
import { useErrorMessage } from '../../hooks/app/use-error-message'
import { useI18n } from '../../hooks/app/use-i18n'
import { useStickerCharacters } from '../../hooks/characters/use-sticker-characters'
import type { Sticker } from '../../types/api'
import { Hint } from '../ui/hint'
import { Notice } from '../ui/notice'
import { RetryNotice } from '../ui/retry-notice'
import { AddIdentity } from './add-identity'
import { IdentityRow } from './identity-row'
import { UnidentifiedSubjects } from './unidentified-subjects'

const isStale = (error: unknown) => error instanceof ApiError && error.status === 409

// The characters this sticker shows now, as the inspector's own section. The analysis above keeps
// the names it recorded; this list is what search and the profiles use, with your decisions first.
export function StickerCharacters({ sticker }: { sticker: Sticker }) {
  const { messages } = useI18n()
  const errorMessage = useErrorMessage()
  const m = messages.inspector
  const state = useStickerCharacters(sticker)
  const { identities, unresolved, review } = state
  const actionError = state.bind.error ?? state.update.error
  return (
    <div className="flex flex-col gap-3 text-small">
      {state.failed && <RetryNotice query={state.failed} />}
      {unresolved && (
        <UnidentifiedSubjects sticker={sticker} unresolved={unresolved} state={state} />
      )}
      {review.isSuccess && !unresolved && <Notice tone="ok">{m.reviewed}</Notice>}
      {isStale(review.error) && <Notice tone="warn">{m.staleReview}</Notice>}
      {review.error && !isStale(review.error) && (
        <Notice tone="danger">{errorMessage(review.error)}</Notice>
      )}
      {state.loaded && identities.length === 0 && <Hint>{m.identitiesEmpty}</Hint>}
      {identities.length > 0 && (
        <ul className="flex flex-col gap-3">
          {identities.map((identity) => (
            <IdentityRow
              key={identity.entry.character.id}
              sticker={sticker}
              identity={identity}
              state={state}
            />
          ))}
        </ul>
      )}
      {actionError && <Notice tone="danger">{errorMessage(actionError)}</Notice>}
      {canEditCatalog && state.loaded && <AddIdentity sticker={sticker} state={state} />}
    </div>
  )
}
