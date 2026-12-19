import { useEffect, useRef } from 'react'
import { assetUrl } from '../../api/client'

type Animation = {
  play(): void
  goToAndStop(frame: number, isFrame: boolean): void
  destroy(): void
}

// TGS is gzip-compressed Lottie JSON. Decompress it in the browser for the light player.
async function loadAnimationData(digest: string, signal: AbortSignal) {
  const response = await fetch(assetUrl(digest), { signal })
  if (!response.ok || !response.body) return null
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json()
}

function useLottie(digest: string, animate: boolean, onError: () => void) {
  const container = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let animation: Animation | undefined
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      const animationData = await loadAnimationData(digest, signal)
      if (signal.aborted) return
      if (animationData === null) throw new Error('Missing animation data.')
      const { default: lottie } = await import('lottie-web/build/player/lottie_light')
      if (signal.aborted || !container.current) return
      animation = lottie.loadAnimation({
        container: container.current,
        renderer: 'svg',
        loop: true,
        autoplay: animate,
        animationData,
      }) as Animation
      if (!animate) animation.goToAndStop(0, true)
    }
    load().catch(() => {
      if (!signal.aborted) onError()
    })
    return () => {
      controller.abort()
      animation?.destroy()
    }
  }, [digest, animate, onError])
  return container
}

// An empty label marks the artwork as decorative, as for an image with empty alt text.
export function TgsPlayer({
  digest,
  animate,
  label,
  onError,
}: {
  digest: string
  animate: boolean
  label: string
  onError: () => void
}) {
  const container = useLottie(digest, animate, onError)
  if (label === '') return <div ref={container} aria-hidden className="size-full" />
  return <div ref={container} role="img" aria-label={label} className="size-full" />
}
