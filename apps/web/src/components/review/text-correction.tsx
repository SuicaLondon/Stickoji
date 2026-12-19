import { useState } from 'react'
import { Textarea } from '../ui/textarea'

// A corrected field typed as text. The text stays exactly as typed while `read` turns it into
// the field's value: lettering as it is, a list one item per line, blank motion as none.
export function TextCorrection<T>({
  initial,
  read,
  onChange,
  label,
  hintId,
  invalid = false,
  lang,
  rows = 3,
  autoFocus = true,
}: {
  initial: string
  read: (text: string) => T
  onChange: (value: T) => void
  label: string
  hintId?: string
  invalid?: boolean
  lang?: string
  rows?: number
  autoFocus?: boolean
}) {
  const [text, setText] = useState(initial)
  return (
    <Textarea
      value={text}
      onChange={(event) => {
        setText(event.target.value)
        onChange(read(event.target.value))
      }}
      aria-label={label}
      aria-describedby={hintId}
      aria-invalid={invalid || undefined}
      lang={lang}
      rows={rows}
      autoFocus={autoFocus}
      className="aria-invalid:border-warn"
    />
  )
}
