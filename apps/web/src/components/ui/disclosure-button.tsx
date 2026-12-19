import { ChevronDown } from 'lucide-react'
import { cn } from '../../utils/shared/cn'
import { Button } from './button'

// With a label, or only the chevron where a row has no room for words. Either way the chevron,
// not the button's hover ground, lines up with the content's right edge.
const looks = {
  label: { size: 'sm', inset: '-mr-3' },
  icon: { size: 'icon', inset: '-mr-2' },
} as const

// Opens and folds the list it controls, from the end of the row above it. `name` completes the
// label for assistive technology where several lists share a screen.
export function DisclosureButton({
  open,
  controls,
  label,
  name,
  look = 'label',
  onToggle,
  className,
}: {
  open: boolean
  controls: string
  label: string
  name?: string
  look?: keyof typeof looks
  onToggle: () => void
  className?: string
}) {
  const { size, inset } = looks[look]
  return (
    <Button
      size={size}
      variant="ghost"
      aria-expanded={open}
      aria-controls={controls}
      aria-label={[label, name].filter(Boolean).join(' ')}
      title={label}
      onClick={onToggle}
      className={cn(inset, className)}
    >
      {look === 'label' && label}
      <ChevronDown
        aria-hidden
        className="size-4 transition-transform duration-150 in-aria-expanded:rotate-180 motion-reduce:transition-none"
      />
    </Button>
  )
}
