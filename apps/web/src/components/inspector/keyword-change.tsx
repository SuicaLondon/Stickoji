import { useI18n } from '../../hooks/app/use-i18n'
import { cn } from '../../utils/shared/cn'
import type { KeywordLanguage } from '../../utils/sticker/keywords'

export type KeywordChange = 'added' | 'removed'

// Added terms are ok green and removed ones warn amber, never danger red, which marks failures,
// or cover red, which marks the chosen version. The sign does not rely on color, and screen
// readers hear the word.
const changes = {
  added: { Tag: 'ins', sign: '+', tone: 'bg-ok-soft text-ok' },
  removed: { Tag: 'del', sign: '−', tone: 'bg-warn-soft text-warn' },
} as const

// A term only one of two compared versions has.
export function KeywordChangeMark({
  term,
  language,
  change,
  className,
}: {
  term: string
  language: KeywordLanguage
  change: KeywordChange
  className?: string
}) {
  const { messages } = useI18n()
  const { Tag, sign, tone } = changes[change]
  const words = {
    added: messages.inspector.keywordAdded,
    removed: messages.inspector.keywordRemoved,
  }
  return (
    <Tag className={cn('rounded-sm box-decoration-clone px-1 no-underline', tone, className)}>
      <span className="sr-only">{words[change]} </span>
      <span aria-hidden>{sign}</span>
      <span lang={language}>{term}</span>
    </Tag>
  )
}
