import type { ReactNode } from 'react'
import { useDrawer } from '../../hooks/app/use-drawer'

// A page beside the content from 80rem. Below that it is a right-hand modal drawer over the page,
// which dims like a dialog's backdrop: a click on the dimmed page closes the drawer, as Escape and
// its close button do. `itemKey` names what it shows, and the drawer takes focus when it changes.
export function Drawer({
  label,
  itemKey,
  onClose,
  children,
}: {
  label: string
  itemKey: string
  onClose: () => void
  children: ReactNode
}) {
  const panel = useDrawer<HTMLElement>(itemKey, onClose)
  return (
    <>
      {/* For the pointer only: the keyboard closes the drawer with Escape or its close button. */}
      <div
        aria-hidden
        // Focus stays in the drawer, in case closing it asks first and the drawer stays open.
        onMouseDown={(event) => event.preventDefault()}
        onClick={onClose}
        className="fixed inset-0 z-10 bg-ink/30 xl:hidden"
      />
      <aside
        ref={panel}
        tabIndex={-1}
        aria-label={label}
        className="relative flex min-h-0 flex-col overflow-y-auto bg-paper pb-4 shadow-page max-xl:fixed max-xl:inset-y-0 max-xl:right-0 max-xl:z-20 max-xl:w-full max-xl:max-w-md max-xl:shadow-float xl:mr-8 xl:mb-8 xl:rounded-panel"
      >
        {children}
      </aside>
    </>
  )
}
