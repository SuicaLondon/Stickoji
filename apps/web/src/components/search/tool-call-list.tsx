import type { Panel } from '../../types/api'
import { ModeChip } from './mode-chip'
import { ToolOutcome } from './tool-outcome'

// The agent's tool calls in order: which mode it used, with what query, and what came back.
export function ToolCallList({ tools }: { tools: Panel['tools'] }) {
  return (
    <ol className="flex flex-col gap-1">
      {tools.map((tool, index) => (
        <li key={index} className="flex items-baseline gap-2 text-data">
          <span className="font-mono text-faint">{index + 1}</span>
          <ModeChip mode={tool.mode} className="text-data" />
          <span className="min-w-0 flex-1 truncate" title={tool.query}>
            {tool.query}
          </span>
          <ToolOutcome tool={tool} />
        </li>
      ))}
    </ol>
  )
}
