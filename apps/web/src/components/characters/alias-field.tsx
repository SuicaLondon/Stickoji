import { Plus, X } from 'lucide-react'
import { useId } from 'react'
import { isComposing } from '../../hooks/app/use-escape'
import { useI18n } from '../../hooks/app/use-i18n'
import type { CharacterForm } from '../../hooks/characters/use-character-form'
import { limits } from '../../utils/characters/character-form'
import { Button } from '../ui/button'
import { Input } from '../ui/input'

// Other names as removable pills, then a field that adds one on Enter. Enter adds the alias
// instead of saving the profile, since the field sits inside the profile's form.
export function AliasField({ form }: { form: CharacterForm }) {
  const { messages, t } = useI18n()
  const m = messages.characters
  const labelId = useId()
  const hintId = useId()
  const full = form.values.aliases.length >= limits.aliases
  let addTitle = m.addAliasAction
  if (form.saving) addTitle = messages.common.saving
  return (
    <div role="group" aria-labelledby={labelId} className="flex flex-col gap-1.5">
      <span id={labelId} className="text-label text-muted">
        {m.aliases}
      </span>
      {form.values.aliases.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {form.values.aliases.map((alias) => (
            <li
              key={alias}
              className="inline-flex h-7 items-center gap-1 rounded-full border border-line-strong bg-paper pr-1 pl-2.5 text-small font-semibold"
            >
              <span className="break-all">{alias}</span>
              <button
                type="button"
                aria-label={t(m.removeAlias, { alias })}
                onClick={() => form.removeAlias(alias)}
                className="rounded-full p-0.5 text-muted hover:bg-sunken hover:text-ink in-aria-disabled:cursor-not-allowed in-aria-disabled:opacity-60"
              >
                <X aria-hidden className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <Input
          value={form.alias}
          aria-label={m.addAlias}
          aria-describedby={hintId}
          placeholder={m.addAlias}
          maxLength={limits.alias}
          disabled={full && form.alias === ''}
          readOnly={form.saving}
          onChange={(event) => form.setAlias(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || isComposing(event.nativeEvent)) return
            event.preventDefault()
            if (!full) form.addAlias()
          }}
          className="flex-1"
        />
        <Button
          unavailable={form.alias.trim() === '' || full}
          onClick={form.addAlias}
          aria-label={m.addAliasAction}
          title={addTitle}
          size="icon"
          className="size-10"
        >
          <Plus aria-hidden className="size-4" />
        </Button>
      </div>
      <span id={hintId} className="text-data text-muted">
        {m.aliasesHint}
      </span>
    </div>
  )
}
