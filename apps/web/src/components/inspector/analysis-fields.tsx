import { TextSearch } from 'lucide-react'
import { useI18n } from '../../hooks/app/use-i18n'
import type { Analysis } from '../../types/api'
import { Detail } from '../ui/detail'
import { EmptyValue } from '../ui/empty-value'
import { AnalysisCharacters } from './analysis-characters'
import { AnalysisFact } from './analysis-fact'
import { KeywordList } from './keyword-list'
import { Lettering } from './lettering'
import { TagList } from './tag-list'
import { ValueList } from './value-list'

// The other list fields share one layout and differ only in their label.
const listFields = ['actions', 'emotions', 'intent'] as const

// All nine structured fields of one analysis revision. Its search keywords close the list in a
// canvas well of their own, apart from the tags they could be mistaken for.
export function AnalysisFields({ data }: { data: Analysis }) {
  const { messages } = useI18n()
  const m = messages.inspector
  return (
    <div className="flex flex-col gap-3">
      <Detail label={m.lettering}>
        <Lettering text={data.text} />
      </Detail>
      <Detail label={m.description}>
        <p lang="en">{data.description}</p>
      </Detail>
      <dl className="grid grid-cols-3 gap-x-3 gap-y-1.5 text-small">
        <AnalysisFact term={m.characters}>
          <AnalysisCharacters data={data} />
        </AnalysisFact>
        {listFields.map((field) => (
          <AnalysisFact key={field} term={m[field]}>
            <ValueList values={data[field]} />
          </AnalysisFact>
        ))}
        <AnalysisFact term={m.motion}>
          {data.motion ?? <EmptyValue>{m.noMotion}</EmptyValue>}
        </AnalysisFact>
        <AnalysisFact term={m.tags} className="flex flex-wrap gap-1">
          <TagList tags={data.tags} />
        </AnalysisFact>
      </dl>
      <Detail label={m.keywords} icon={TextSearch}>
        <KeywordList
          keywords={data.keywords}
          className="mt-1 rounded-control bg-canvas px-3 py-2.5"
        />
      </Detail>
    </div>
  )
}
