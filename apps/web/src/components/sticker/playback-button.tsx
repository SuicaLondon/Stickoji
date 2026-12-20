import { Pause, Play } from 'lucide-react'
import { useContext } from 'react'
import { useI18n } from '../../hooks/app/use-i18n'
import { buttonStyle } from '../../utils/shared/button-style'
import { StickerPlayback } from './sticker-art'

// Drawers and sheets need their own control because they make the navigation inert.
export function PlaybackButton({ navClassName }: { navClassName?: string }) {
  const { messages } = useI18n()
  const playback = useContext(StickerPlayback)
  if (!playback) return null
  let label = messages.app.playPreviews
  let Icon = Play
  if (playback.playing) {
    label = messages.app.pausePreviews
    Icon = Pause
  }
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={playback.toggle}
      className={navClassName ?? buttonStyle({ size: 'icon' })}
    >
      <Icon aria-hidden className="size-4" />
      {navClassName && <span className="max-lg:hidden">{label}</span>}
    </button>
  )
}
