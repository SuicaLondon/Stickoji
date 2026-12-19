import { Columns4 } from 'lucide-react'
import { useI18n } from '../../hooks/app/use-i18n'
import type { SearchSession } from '../../hooks/search/use-search-session'
import { Button } from '../ui/button'
import { Panel } from '../ui/panel'
import { SearchField } from '../ui/search-field'
import { CharacterPicker } from './character-picker'
import { ScopePicker } from './scope-picker'
import { ScopeSummary } from './scope-summary'

// Choose the scope, then the query. Submitting, with Enter or the compare button, runs all four
// modes; each lane can also rerun its own mode.
export function SearchForm({ session }: { session: SearchSession }) {
  const { messages } = useI18n()
  const m = messages.search
  return (
    <Panel
      as="form"
      className="mx-5 flex flex-col gap-4 p-5 lg:mx-8"
      onSubmit={(event) => {
        event.preventDefault()
        session.search('compare')
      }}
    >
      <div className="flex flex-col gap-1.5">
        <ScopePicker
          collections={session.collections}
          loaded={session.loaded}
          selected={session.selected}
          onToggle={session.toggle}
        />
        <ScopeSummary session={session} />
      </div>
      <CharacterPicker session={session} />
      <div className="flex flex-wrap items-center gap-2">
        <SearchField
          label={m.query}
          value={session.query}
          onValueChange={session.setQuery}
          maxLength={512}
          size="lg"
          className="min-w-64 flex-1"
        />
        <Button
          type="submit"
          variant="primary"
          disabled={!session.canRun('compare')}
          busy={session.running === 'compare'}
        >
          <Columns4 aria-hidden className="size-4" />
          {m.compare}
        </Button>
      </div>
    </Panel>
  )
}
