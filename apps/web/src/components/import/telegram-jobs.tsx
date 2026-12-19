import { useId, useState } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import type { Messages } from '../../locales/en'
import type { Job } from '../../types/api'
import { countJobs, jobStates } from '../../utils/queue/jobs'
import { JobList } from '../queue/job-list'
import { DisclosureButton } from '../ui/disclosure-button'

// Longer lists start folded, so the receipt's next steps stay in reach.
const shortList = 6

// The jobs per state in queue order, as the queue's filters name them: "Running 1 · Completed 1".
function stateSummary(jobs: Job[], status: Messages['status']) {
  const counts = countJobs(jobs)
  return jobStates
    .filter((state) => counts[state] > 0)
    .map((state) => `${status[state]} ${counts[state]}`)
    .join(' · ')
}

// The imported stickers' jobs: how many are in each state, then each sticker with its own state
// and the queue's retry action.
export function TelegramJobs({ jobs, name }: { jobs: Job[]; name: string }) {
  const { messages, t } = useI18n()
  const m = messages.import.telegram
  const listId = useId()
  const [toggled, setToggled] = useState<boolean>()
  const long = jobs.length > shortList
  const open = toggled ?? !long
  let disclosure = m.showJobs
  if (open) disclosure = m.hideJobs
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-small text-muted">{stateSummary(jobs, messages.status)}</p>
        {long && (
          <DisclosureButton
            open={open}
            controls={listId}
            label={disclosure}
            onToggle={() => setToggled(!open)}
          />
        )}
      </div>
      {open && <JobList id={listId} jobs={jobs} label={t(m.jobsLabel, { name })} />}
    </div>
  )
}
