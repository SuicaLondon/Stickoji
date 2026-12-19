import { ImageOff } from 'lucide-react'
import { useCallback, useState } from 'react'
import { assetUrl, framePreviewUrl, stickerMediaEnabled } from '../../api/client'
import type { Artwork } from '../../types/api'
import { cn } from '../../utils/shared/cn'
import { TgsPlayer } from './tgs-player'

type Props = {
  art: Artwork
  animate?: boolean
  label: string
  fallbackText?: string
  className?: string
}

// Animated GIF, WebP and APNG show the API's first-frame preview until they should play.
function imageSource({ digest, moving }: Artwork, animate: boolean) {
  if (moving && !animate) return framePreviewUrl(digest)
  return assetUrl(digest)
}

export function StickerArt(props: Props) {
  if (!stickerMediaEnabled)
    return <MissingArt label={props.label} fallbackText={props.fallbackText} />
  return <DeferredArt key={props.art.digest} {...props} />
}

function MissingArt({ label, fallbackText }: Pick<Props, 'label' | 'fallbackText'>) {
  if (fallbackText)
    return (
      <span className="line-clamp-3 text-center text-small font-semibold wrap-anywhere">
        {fallbackText}
      </span>
    )
  return <ImageOff className="size-1/3 text-faint" aria-label={label || undefined} />
}

function DeferredArt({ art, animate = false, label, fallbackText, className }: Props) {
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === 'undefined')
  const [failed, setFailed] = useState(false)
  const onError = useCallback(() => setFailed(true), [])
  // Wait for the slot to enter the scroll area before starting any media request.
  const observe = useCallback((slot: HTMLSpanElement | null) => {
    if (!slot) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) setVisible(true)
    })
    observer.observe(slot)
    return () => observer.disconnect()
  }, [])
  const box = cn('size-full object-contain', className)
  if (!visible) return <span ref={observe} className={box} aria-hidden />
  if (failed) return <MissingArt label={label} fallbackText={fallbackText} />
  if (art.format === 'tgs')
    return <TgsPlayer digest={art.digest} animate={animate} label={label} onError={onError} />
  if (art.format === 'webm')
    return (
      <video
        key={String(animate)}
        className={box}
        src={assetUrl(art.digest)}
        onError={onError}
        aria-label={label}
        muted
        loop
        playsInline
        autoPlay={animate}
        preload="metadata"
      />
    )
  return (
    <img
      className={box}
      src={imageSource(art, animate)}
      alt={label}
      onError={onError}
      decoding="async"
    />
  )
}
