import { PageHeader } from '../ui/page-header'
import { CrashNotice } from './crash-notice'

export function CrashedPage({ title }: { title: string }) {
  return (
    <div className="flex flex-col">
      <PageHeader title={title} />
      <div className="px-5 pb-5 lg:px-8 lg:pb-8">
        <CrashNotice />
      </div>
    </div>
  )
}
