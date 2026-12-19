import { useI18n } from '../../hooks/app/use-i18n'
import type { RevisionCompareState } from '../../hooks/review/use-revision-compare'
import { Hint } from '../ui/hint'
import { Notice } from '../ui/notice'
import { FieldComparison } from './field-comparison'
import { FieldGroups } from './field-groups'
import { RevisionPicker } from './revision-picker'

// The two revisions chosen for comparison and their fields, the differing ones first.
export function RevisionFields({
  compare,
  pair,
}: {
  compare: RevisionCompareState
  pair: NonNullable<RevisionCompareState['pair']>
}) {
  const { messages, t } = useI18n()
  const r = messages.review
  const { from, to } = pair
  const same = from.id === to.id
  const labels: [string, string] = [
    t(messages.inspector.revision, { n: compare.numberOf(from) }),
    t(messages.inspector.revision, { n: compare.numberOf(to) }),
  ]
  const groups = [
    { title: r.changed, fields: pair.changed },
    { title: r.same, fields: pair.unchanged },
  ]
  return (
    <>
      <div className="grid gap-2 md:grid-cols-2">
        <RevisionPicker
          label={r.from}
          revision={from}
          revisions={compare.revisions}
          numberOf={compare.numberOf}
          onChange={(id) => compare.choose('from', id)}
        />
        <RevisionPicker
          label={r.to}
          revision={to}
          revisions={compare.revisions}
          numberOf={compare.numberOf}
          onChange={(id) => compare.choose('to', id)}
        />
      </div>
      {same && <Hint>{r.sameRevision}</Hint>}
      {!same && pair.changed.length === 0 && <Notice>{r.noDifferences}</Notice>}
      <FieldGroups
        groups={groups}
        renderField={(field) => (
          <FieldComparison
            key={field}
            field={field}
            before={from.data}
            after={to.data}
            changed={pair.changed.includes(field)}
            labels={labels}
          />
        )}
      />
    </>
  )
}
