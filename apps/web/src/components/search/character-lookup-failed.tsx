import { useI18n } from '../../hooks/app/use-i18n'
import type { SearchSession } from '../../hooks/search/use-search-session'
import type { CombinedRetry } from '../../utils/shared/combined-retry'
import { Button } from '../ui/button'
import { Hint } from '../ui/hint'
import { RetryNotice } from '../ui/retry-notice'
import { CharacterFieldset } from './character-fieldset'

// The characters could not be loaded, so a character filter cannot be checked. The filter the
// link asked for stays, and search waits, until a retry loads them or the admin searches
// without it.
export function CharacterLookupFailed({
  session,
  failed,
}: {
  session: SearchSession
  failed: CombinedRetry
}) {
  const { messages, t } = useI18n()
  const m = messages.search
  return (
    <CharacterFieldset>
      <RetryNotice query={failed}>{m.charactersFailed}</RetryNotice>
      {session.chosen.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Hint>{t(m.charactersWaiting, { count: session.chosen.length })}</Hint>
          <Button size="sm" variant="ghost" onClick={session.clearCharacters}>
            {m.withoutCharacters}
          </Button>
        </div>
      )}
    </CharacterFieldset>
  )
}
