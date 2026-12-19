import { Panel } from '../ui/panel'
import { Skeleton } from '../ui/skeleton'

// A page of empty slots while the library loads.
export function TileSkeletons({ count = 12 }: { count?: number }) {
  return (
    <Panel className="grid grid-cols-tiles gap-2 p-3">
      {Array.from({ length: count }, (_, index) => (
        <Skeleton key={index} className="aspect-square" />
      ))}
    </Panel>
  )
}
