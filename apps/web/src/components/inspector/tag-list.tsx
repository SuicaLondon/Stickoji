import { useI18n } from '../../hooks/app/use-i18n'
import { TagChip } from '../sticker/tag-chip'
import { EmptyValue } from '../ui/empty-value'

// Tags the analysis suggested. They are read-only; manual tags have their own editor.
export function TagList({ tags }: { tags: string[] }) {
  const { messages } = useI18n()
  if (tags.length === 0) return <EmptyValue>{messages.common.none}</EmptyValue>
  return tags.map((tag) => <TagChip key={tag} tag={tag} />)
}
