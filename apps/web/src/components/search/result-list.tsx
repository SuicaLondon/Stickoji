import type { Panel, SearchMode } from '../../types/api'
import { ResultRow } from './result-row'

// Ranked results. Scores compare within one mode, never across modes.
export function ResultList({ mode, results }: { mode: SearchMode; results: Panel['results'] }) {
  return (
    <ol className="flex flex-col">
      {results.map((result, index) => (
        <ResultRow key={result.id} mode={mode} result={result} rank={index + 1} />
      ))}
    </ol>
  )
}
