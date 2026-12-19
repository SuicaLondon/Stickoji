import { Skeleton } from '../ui/skeleton'

const rows = [0, 1, 2]

// Placeholder rows in the shape of results while a lane's search runs.
export function ResultSkeleton() {
  return (
    <div className="flex flex-col">
      {rows.map((row) => (
        <div key={row} className="flex items-center gap-2.5 px-2 py-1.5">
          <span className="w-4 shrink-0" />
          <Skeleton className="size-12 shrink-0" />
          <span className="flex flex-1 flex-col gap-1.5">
            <Skeleton className="h-3 w-3/4" />
            <Skeleton className="h-2.5 w-1/3" />
          </span>
        </div>
      ))}
    </div>
  )
}
