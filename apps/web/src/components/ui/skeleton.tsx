import { cn } from '../../utils/shared/cn'

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn('animate-shimmer rounded-slot bg-sunken motion-reduce:animate-none', className)}
    />
  )
}
