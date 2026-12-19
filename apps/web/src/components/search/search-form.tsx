import { Columns4, Search } from 'lucide-react'
import { hostedDashboard } from '../../dashboard'
import { useI18n } from '../../hooks/app/use-i18n'
import type { SearchSession } from '../../hooks/search/use-search-session'
import type { Messages } from '../../locales/en'
import { Button } from '../ui/button'
import { Panel } from '../ui/panel'
import { SearchField } from '../ui/search-field'
import { CharacterPicker } from './character-picker'
import { ScopePicker } from './scope-picker'
import { ScopeSummary } from './scope-summary'

// Enter always runs a free description search online. Paid comparison is a separate button.
function submitAction(messages: Messages) {
  if (hostedDashboard)
    return { mode: 'description', Icon: Search, label: messages.search.searchDescriptions } as const
  return { mode: 'compare', Icon: Columns4, label: messages.search.compare } as const
}

export function SearchForm({ session }: { session: SearchSession }) {
  const { messages } = useI18n()
  const action = submitAction(messages)
  const paidCompare = hostedDashboard && session.canUseAi
  let variant: 'primary' | 'secondary' = 'primary'
  if (paidCompare) variant = 'secondary'
  return (
    <Panel
      as="form"
      className="mx-5 flex flex-col gap-4 p-5 lg:mx-8"
      onSubmit={(event) => {
        event.preventDefault()
        session.search(action.mode)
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
          label={messages.search.query}
          value={session.query}
          onValueChange={session.setQuery}
          maxLength={512}
          size="lg"
          className="min-w-64 flex-1"
        />
        <Button
          type="submit"
          variant={variant}
          disabled={!session.canRun(action.mode)}
          busy={session.running === action.mode}
        >
          <action.Icon aria-hidden className="size-4" />
          {action.label}
        </Button>
        {paidCompare && (
          <Button
            type="button"
            variant="primary"
            disabled={!session.canRun('compare')}
            busy={session.running === 'compare'}
            onClick={() => session.search('compare')}
          >
            <Columns4 aria-hidden className="size-4" />
            {messages.search.paidCompare}
          </Button>
        )}
      </div>
    </Panel>
  )
}
