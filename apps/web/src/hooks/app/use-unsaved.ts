import { createContext, useEffect, useInsertionEffect, useState } from 'react'

// The part of the Navigation API used here, which TypeScript 5.9 does not describe yet.
type Navigation = EventTarget & {
  currentEntry: NavigationHistoryEntry
  traverseTo: (key: string) => { committed: Promise<unknown> }
}
export const { navigation } = globalThis as { navigation?: Navigation }

// Sent once edits are gone: the page may follow the address again, and a question about them ends.
export const editsSettled = 'stickoji:edits-settled'
const settle = () => window.dispatchEvent(new Event(editsSettled, { cancelable: true }))

// Whether the question about leaving the page is open. An open dialog then does not ask as well.
export const PageAsks = createContext(false)

// The forms on screen with unsaved edits. Manual tags stay on screen at every address of their
// sticker, such as under its open review. Every other form is lost at any other address.
const edits = new Set<{ keptAt?: string; since: number }>()

// Where the browser is in its history. Without the Navigation API no entry can tell, so each keeps
// its place in its own state, which a reload leaves alone. A new one comes after the last.
let nextPlace = 0
export function historyPlace() {
  if (navigation) return 0
  let place: number | undefined = window.history.state?.place
  if (place === undefined) {
    place = nextPlace
    window.history.replaceState({ place }, '')
  }
  nextPlace = place + 1
  return place
}

// Starts before the dashboard, because the address can change while the account is still checked.
export function trackHistory() {
  historyPlace()
  window.addEventListener('popstate', historyPlace)
}

// The page on screen: its address and its entry in the browser's history.
let shown: { hash: string; entry?: NavigationHistoryEntry; place: number } | undefined

export const isShown = (hash: string) => hash === shown?.hash

function lostAt(hash: string) {
  if (isShown(hash)) return []
  return [...edits].filter(({ keptAt }) => !keptAt || !`${hash}&`.startsWith(`${keptAt}&`))
}

export const losesEdits = (hash: string) => lostAt(hash).length > 0

// Whether a request may be saving edits. One that began before them, such as an import, is not.
export const maySaveEdits = (began: number) => [...edits].some(({ since }) => since <= began)

// The page follows the address, except to where it would lose edits. Back and Forward have already
// moved the browser by then, so the page stays until the admin decides.
export function followAddress() {
  const { hash } = window.location
  const place = historyPlace()
  if (!shown || !losesEdits(hash)) shown = { hash, entry: navigation?.currentEntry, place }
  return shown
}

// Opens an address without asking, once the edits it would lose were saved, discarded or deleted.
// The form may not have rendered that yet, so its edits are dropped here. An admin who is already
// on the way somewhere else goes there instead.
export function leaveFor(hash: string, how: 'push' | 'replace' = 'push') {
  for (const edit of lostAt(hash)) edits.delete(edit)
  if (!settle()) return
  if (how === 'replace') {
    // The new entry takes the place of this one.
    nextPlace -= 1
    window.location.replace(hash)
  } else window.location.hash = hash
}

// Opens an address at the end of a save, which can come while SessionGate hides the page to check
// the account, or after the admin has left. An effect waits for the page to come back, and never
// runs once it is gone. The saved form has rendered by then, so edits that are left belong to
// another form, and LeaveGuard asks about them.
export function useLeaveFor() {
  const [way, setWay] = useState<{ from?: string; to: string }>()
  useEffect(() => {
    if (!way) return
    // LeaveGuard comes back after this effect, and may know where else the admin wants to go. After
    // Back or Forward the browser is there already, and the page follows it.
    queueMicrotask(() => {
      // An admin who answers that they stay is not asked again after the next check.
      setWay(undefined)
      if (window.location.hash === way.from && settle()) window.location.hash = way.to
    })
  }, [way])
  return (to: string) => setWay({ from: shown?.hash, to })
}

// While `unsaved`, leaving asks first and closing the tab shows the browser's own warning. An
// insertion effect, because <Activity> stops every other kind while SessionGate checks the account.
export function useUnsaved(unsaved: boolean, keptAt?: string) {
  useInsertionEffect(() => {
    if (!unsaved) return
    const edit = { keptAt, since: Date.now() }
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    edits.add(edit)
    window.addEventListener('beforeunload', warn)
    return () => {
      edits.delete(edit)
      window.removeEventListener('beforeunload', warn)
      // React allows no updates while it commits.
      queueMicrotask(settle)
    }
  }, [unsaved, keptAt])
}
