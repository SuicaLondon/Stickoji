import { X } from 'lucide-react'
import { useI18n } from '../../hooks/app/use-i18n'
import { cn } from '../../utils/shared/cn'
import { Button } from './button'

// Closes a dialog or a drawer from the end of its title row. The mark, not its round hover
// ground, lines up with the content's right edge.
export function CloseButton({ onClick, className }: { onClick: () => void; className?: string }) {
  const { messages } = useI18n()
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={messages.common.close}
      onClick={onClick}
      className={cn('-mr-2', className)}
    >
      <X aria-hidden className="size-4" />
    </Button>
  )
}
