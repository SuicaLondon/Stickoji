import { useI18n } from '../../hooks/app/use-i18n'

// Names the artwork's motion: animated or still.
export function MotionLabel({ moving }: { moving: boolean }) {
  const { messages } = useI18n()
  if (moving) return messages.common.animated
  return messages.common.still
}
