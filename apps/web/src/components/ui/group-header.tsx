import type { ReactNode } from 'react'

// The head of every group of stickers, from a collection down to a set in the picker: its photo,
// its name over one line of facts and, where a group lists them, the characters on its stickers,
// then its actions at the end of the row. This one layout keeps every level aligned: all parts
// center on the row, and on a phone the actions take their own.
export function GroupHeader({
  photo,
  title,
  facts,
  characters,
  children,
}: {
  photo?: ReactNode
  // The heading, with any badge that belongs to the name.
  title: ReactNode
  facts: ReactNode
  characters?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <div className="flex min-w-0 flex-1 basis-72 items-center gap-4">
        {photo}
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">{title}</div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-small text-muted">
            {facts}
          </div>
          {characters}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 empty:hidden max-sm:w-full">{children}</div>
    </div>
  )
}
