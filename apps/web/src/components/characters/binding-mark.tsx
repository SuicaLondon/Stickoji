import { PenLine, Sparkles } from 'lucide-react'
import { useI18n } from '../../hooks/app/use-i18n'
import type { CharacterBinding } from '../../types/api'
import { identityState } from '../../utils/characters/sticker-identities'

// Who put the character on the sticker: a spark for an AI match, a pen for your own decision,
// the same marks AI and manual tags wear.
export function BindingMark({ binding }: { binding: CharacterBinding }) {
  const { messages } = useI18n()
  const label = messages.inspector.states[identityState(binding)]
  let Icon = Sparkles
  if (binding.manual !== null) Icon = PenLine
  return (
    <span title={label} className="flex text-faint">
      <Icon aria-hidden className="size-3.5" />
      <span className="sr-only">{label}</span>
    </span>
  )
}
