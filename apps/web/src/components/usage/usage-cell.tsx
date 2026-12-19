import { cn } from '../../utils/shared/cn'

// A numeric usage value. Flagged values, such as unknown costs, read as words in warning ink.
export function UsageCell({ value, flagged }: { value: string; flagged: boolean }) {
  return (
    <td
      className={cn('px-3 py-1.5 text-right font-mono text-data', flagged && 'font-sans text-warn')}
    >
      {value}
    </td>
  )
}
