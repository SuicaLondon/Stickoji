import type { ReactNode } from 'react'
import { useLeaving } from '../../hooks/app/use-leaving'
import { PageAsks } from '../../hooks/app/use-unsaved'
import { DiscardDialog } from '../ui/discard-dialog'

// Asks before the dashboard leaves unsaved edits. The question mounts when it is first needed.
export function LeaveGuard({ children }: { children: ReactNode }) {
  const { asked, question } = useLeaving()
  return (
    <PageAsks value={question.open}>
      {children}
      {asked && <DiscardDialog {...question} />}
    </PageAsks>
  )
}
