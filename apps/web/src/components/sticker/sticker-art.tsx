import { useQuery } from '@tanstack/react-query'
import { ImageOff } from 'lucide-react'
import { createContext, useCallback, useContext, useState } from 'react'
import { artworkQuery } from '../../api/artwork'
import { assetUrl, framePreviewUrl } from '../../api/client'
import { hostedDashboard, stickerMediaEnabled } from '../../dashboard'
import type { Artwork } from '../../types/api'
import { cn } from '../../utils/shared/cn'
import { TgsPlayer } from './tgs-player'

// Outside Library and Collections, each preview controls its own playback.
export const StickerPlayback = createContext<{ playing: boolean; toggle: () => void } | undefined>(
  undefined,
)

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

function HostedImage({ art, label, fallbackText }: Props) {
  const { data, isError } = useQuery(artworkQuery(art.digest))
  const [failed, setFailed] = useState(false)
  const attach = useCallback(
    (image: HTMLImageElement | null) => {
      if (!image || !data) return
      const url = URL.createObjectURL(data)
      image.src = url
      return () => URL.revokeObjectURL(url)
    },
    [data],
  )
  if (isError || failed) return <MissingArt label={label} fallbackText={fallbackText} />
  if (!data) return null
  return (
    <img
      ref={attach}
      className="size-full object-contain"
      alt={label}
      onError={() => setFailed(true)}
      decoding="async"
    />
  )
}

// One observer serves every slot on the page. Thousands of tiles would otherwise each run an
// observer of their own.
const slotListeners = new Map<Element, (visible: boolean) => void>()
let slotObserver: IntersectionObserver | undefined

function observeSlot(slot: Element, onChange: (visible: boolean) => void) {
  slotObserver ??= new IntersectionObserver((entries) => {
    for (const entry of entries) slotListeners.get(entry.target)?.(entry.isIntersecting)
  })
  slotListeners.set(slot, onChange)
  slotObserver.observe(slot)
  return () => {
    slotListeners.delete(slot)
    slotObserver?.unobserve(slot)
  }
}

function DeferredArt(props: Props) {
  const { art, className } = props
  const autoplay = useContext(StickerPlayback)?.playing
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === 'undefined')
  // Wait for the slot to enter the scroll area before starting any media request.
  const observe = useCallback((slot: HTMLSpanElement | null) => {
    if (!slot || typeof IntersectionObserver === 'undefined') return
    return observeSlot(slot, setVisible)
  }, [])
  // Keep the slot mounted while scrolling. Leaving the viewport drops queued hosted
  // downloads and removes active players, including images with no pause control.
  const hostedStill = hostedDashboard && !art.moving && art.format === 'webp'
  if (hostedStill || (art.moving && autoplay !== undefined))
    return (
      <span ref={observe} className={cn('flex size-full items-center justify-center', className)}>
        {visible && hostedStill && <HostedImage {...props} />}
        {visible && !hostedStill && <Media {...props} animate={autoplay} />}
      </span>
    )
  if (!visible) return <span ref={observe} className={cn('size-full', className)} aria-hidden />
  return <Media {...props} />
}

function Media({ art, animate = false, label, fallbackText, className }: Props) {
  const [failed, setFailed] = useState(false)
  const onError = useCallback(() => setFailed(true), [])
  if (failed) return <MissingArt label={label} fallbackText={fallbackText} />
  if (art.format === 'tgs')
    return <TgsPlayer digest={art.digest} animate={animate} label={label} onError={onError} />
  const box = cn('size-full object-contain', className)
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
