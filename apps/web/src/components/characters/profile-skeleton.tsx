import { Skeleton } from '../ui/skeleton'

// Holds the profile's shape while the character and the library load.
export function ProfileSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-4 px-5 py-5 lg:px-8 lg:pb-8">
      <Skeleton className="h-8 w-32" />
      <div className="flex items-center gap-5">
        <Skeleton className="size-28 rounded-panel" />
        <Skeleton className="h-10 w-56" />
      </div>
      <Skeleton className="h-48 rounded-panel" />
    </div>
  )
}
