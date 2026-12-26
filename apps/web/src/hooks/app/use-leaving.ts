import { useIsMutating } from '@tanstack/react-query'
import { useEffect, useEffectEvent, useState } from 'react'
import { flushSync } from 'react-dom'
import {
  editsSettled,
  followAddress,
  historyPlace,
  isShown,
  leaveFor,
  losesEdits,
  maySaveEdits,
  navigation,
} from './use-unsaved'

type NavigateEvent = Event & {
  navigationType: string
  hashChange: boolean
  destination: { url: string }
}

export function useLeaving() {
  // Where the admin wants to go, and whether to ask already. Without a hash, the browser is there.
  // Undefined until the first wish, and null once answered.
  const [wish, setWish] = useState<{ hash?: string; ask: boolean } | null>()
  const saving = useIsMutating({ predicate: ({ state }) => maySaveEdits(state.submittedAt) }) > 0
  const asking = wish?.ask === true
  const waiting = wish?.ask === false

  const want = (hash?: string) => setWish({ hash, ask: asking || !saving })

  function leave() {
    // The question closes first, so the page can take focus again.
    flushSync(() => setWish(null))
    leaveFor(wish?.hash ?? window.location.hash)
  }

  const onNavigate = useEffectEvent((event: NavigateEvent) => {
    // Another site is left to the browser's own warning.
    if (event.navigationType !== 'push' || !event.hashChange) return
    const { hash } = new URL(event.destination.url)
    if (!losesEdits(hash)) return
    event.preventDefault()
    want(hash)
  })
  const onAddress = useEffectEvent(() => {
    const { hash } = window.location
    if (losesEdits(hash)) want()
    // Back on the page after staying, when a link may be waiting for its answer already.
    else if (wish && (wish.hash === undefined || !isShown(hash))) setWish(null)
    // Another entry can have the same address, and then no `hashchange` reports the move.
    followAddress()
  })
  const goOn = useEffectEvent(() => {
    if (wish && !losesEdits(wish.hash ?? window.location.hash)) leave()
  })
  const onSettled = useEffectEvent((event: Event) => {
    if (!wish) return
    event.preventDefault()
    // An effect may have sent this, and React cannot close the question before that ends.
    queueMicrotask(() => goOn())
  })
  useEffect(() => {
    const stop = (event: Event) => onNavigate(event as NavigateEvent)
    const move = () => onAddress()
    const settled = (event: Event) => onSettled(event)
    navigation?.addEventListener('navigate', stop)
    window.addEventListener('popstate', move)
    window.addEventListener(editsSettled, settled)
    // While SessionGate hid the dashboard and stopped these listeners, the address may have moved
    // and a save may have landed.
    move()
    queueMicrotask(() => goOn())
    return () => {
      navigation?.removeEventListener('navigate', stop)
      window.removeEventListener('popstate', move)
      window.removeEventListener(editsSettled, settled)
    }
  }, [])

  // Most saves land within a second, and the page then moves on without a question. After one that
  // fails or takes longer, the admin decides.
  const ask = useEffectEvent(() => setWish(wish && { ...wish, ask: true }))
  useEffect(() => {
    if (!waiting) return
    let patience = 0
    if (saving) patience = 1000
    const timer = setTimeout(() => ask(), patience)
    return () => clearTimeout(timer)
  }, [waiting, saving])

  return {
    asked: wish !== undefined,
    question: {
      open: asking,
      onStay: () => {
        // The dialog also reports, a frame late, that it closed after an answer.
        if (!asking) return
        setWish(null)
        const { hash, entry, place } = followAddress()
        if (window.location.hash === hash) return
        const steps = place - historyPlace()
        // By its key and not by a number of steps, because another Back may be on its way. Only
        // an entry that another address has replaced takes this address again.
        if (navigation && entry && entry.index >= 0)
          navigation.traverseTo(entry.key).committed.catch(() => {})
        else if (steps !== 0) window.history.go(steps)
        else window.history.replaceState(window.history.state, '', hash)
      },
      onDiscard: leave,
    },
  }
}
