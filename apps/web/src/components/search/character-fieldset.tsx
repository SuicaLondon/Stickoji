import type { ReactNode } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'

// The required characters under the collections, in whichever state they are.
export function CharacterFieldset({ children }: { children: ReactNode }) {
  const { messages } = useI18n()
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 font-display text-title">{messages.search.characters}</legend>
      {children}
    </fieldset>
  )
}
