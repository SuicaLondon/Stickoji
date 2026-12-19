import { useCallback, useRef, useState } from 'react'
import type { HeldCharge } from '../../types/api'

export type HeldRow = { charge: HeldCharge; recorded: number | undefined }

const byAge = (a: HeldRow, b: HeldRow) =>
  a.charge.created_at.localeCompare(b.charge.created_at) || a.charge.id.localeCompare(b.charge.id)

// The API's held charges, oldest first, plus the ones recorded on this page. A recorded charge
// stays in its place with its next step until the admin dismisses it; then focus returns to the
// section heading.
export function useHeldCharges(charges: HeldCharge[] | undefined) {
  const [recorded, setRecorded] = useState<HeldRow[]>([])
  const heading = useRef<HTMLHeadingElement>(null)
  const record = useCallback(
    (charge: HeldCharge, cost: number) =>
      setRecorded((rows) => [...rows, { charge, recorded: cost }]),
    [],
  )
  const dismiss = useCallback((id: string) => {
    setRecorded((rows) => rows.filter((row) => row.charge.id !== id))
    heading.current?.focus()
  }, [])
  const done = new Set(recorded.map((row) => row.charge.id))
  const open = (charges ?? [])
    .filter((charge) => !done.has(charge.id))
    .map((charge) => ({ charge, recorded: undefined }))
  return {
    rows: [...open, ...recorded].sort(byAge),
    loaded: charges !== undefined,
    heading,
    record,
    dismiss,
  }
}
