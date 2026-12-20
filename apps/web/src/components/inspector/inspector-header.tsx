import type { Sticker } from '../../types/api'
import { catalogCode } from '../../utils/sticker/catalog-code'
import { MotionLabel } from '../sticker/motion-label'
import { PlaybackButton } from '../sticker/playback-button'
import { CloseButton } from '../ui/close-button'

export function InspectorHeader({ sticker, onClose }: { sticker: Sticker; onClose: () => void }) {
  return (
    <div className="flex items-center gap-2 px-5 pt-4 pb-2">
      <span className="font-mono text-small font-bold">{catalogCode(sticker.digest)}</span>
      <span className="rounded-full bg-sunken px-2 text-data font-bold text-muted uppercase">
        {sticker.format}
      </span>
      <span className="text-small text-muted">
        <MotionLabel moving={sticker.moving} />
      </span>
      <div className="ml-auto flex items-center gap-1">
        {sticker.moving && <PlaybackButton />}
        <CloseButton onClick={onClose} />
      </div>
    </div>
  )
}
