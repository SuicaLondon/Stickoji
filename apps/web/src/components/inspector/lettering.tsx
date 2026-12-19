import { useI18n } from '../../hooks/app/use-i18n'
import { Hint } from '../ui/hint'

// Lettering keeps its original script and line breaks in either interface language.
export function Lettering({ text }: { text: string }) {
  const { messages } = useI18n()
  if (text === '') return <Hint tone="faint">{messages.inspector.noLettering}</Hint>
  return (
    <p lang="" className="text-xl/snug font-medium whitespace-pre-wrap">
      {text}
    </p>
  )
}
