import type { ReactNode } from 'react'

// Stands in for a missing value, such as "None" in a list of facts.
export function EmptyValue({ children }: { children: ReactNode }) {
  return <span className="text-faint">{children}</span>
}
