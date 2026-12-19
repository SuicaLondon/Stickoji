import type { ReactNode } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import type { Analysis } from '../../types/api'
import { valuesOf, type ReviewField } from '../../utils/review/review-fields'
import { keywordsOf } from '../../utils/sticker/keywords'
import type { KeywordChange } from '../inspector/keyword-change'
import { KeywordList } from '../inspector/keyword-list'
import { Lettering } from '../inspector/lettering'
import { TagList } from '../inspector/tag-list'
import { ValueList } from '../inspector/value-list'
import { EmptyValue } from '../ui/empty-value'
import { CharacterValues } from './character-values'

// The version this one is shown beside, and what a keyword only this one has means.
export type Compared = { other: Analysis; change: KeywordChange }

// One field of one version, read-only and shown as the inspector shows it: lettering keeps its
// script and line breaks, and an empty value says so. Keywords say when an older revision has
// none, and beside another version they mark the terms only this one has, language by language
// level with that version's.
export function FieldValue({
  field,
  data,
  compared,
}: {
  field: ReviewField
  data: Analysis
  compared?: Compared
}) {
  const { messages } = useI18n()
  if (field === 'keywords') {
    // Beside a version without keywords every term would be new, and that version says so.
    let diff
    if (compared?.other.keywords !== undefined)
      diff = { against: keywordsOf(compared.other.keywords), change: compared.change }
    return <KeywordList keywords={data.keywords} diff={diff} aligned={compared !== undefined} />
  }
  const values = valuesOf(data)
  const views: Record<Exclude<ReviewField, 'keywords'>, () => ReactNode> = {
    text: () => <Lettering text={values.text} />,
    description: () => <p lang="en">{values.description}</p>,
    characters: () => <CharacterValues characters={values.characters} />,
    actions: () => <ValueList values={values.actions} />,
    emotions: () => <ValueList values={values.emotions} />,
    intent: () => <ValueList values={values.intent} />,
    tags: () => (
      <span className="flex flex-wrap gap-1">
        <TagList tags={values.tags} />
      </span>
    ),
    motion: () => values.motion ?? <EmptyValue>{messages.inspector.noMotion}</EmptyValue>,
  }
  return <div className="min-w-0 break-words">{views[field]()}</div>
}
