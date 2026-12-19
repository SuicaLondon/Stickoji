import { Skeleton } from '../ui/skeleton'

// Three cards hold the shelf's shape while the profiles and the library load.
export function DirectorySkeleton() {
  return (
    <ul aria-hidden className="grid grid-cols-shelf gap-4 lg:gap-5">
      {['first', 'second', 'third'].map((key) => (
        <li key={key} className="flex flex-col gap-3 rounded-panel bg-paper p-2 shadow-page">
          <Skeleton className="aspect-square" />
          <Skeleton className="mx-2 h-5 w-2/3" />
          <Skeleton className="mx-2 mb-2 h-4 w-1/2" />
        </li>
      ))}
    </ul>
  )
}
