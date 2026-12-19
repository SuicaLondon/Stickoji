import { createContext, useContext } from 'react'
import type { GetResponse } from '../../types/api'
import type { Page } from './use-route'

export type Account = NonNullable<GetResponse<'/auth/session'>['account']> & {
  signOut: () => Promise<void>
  signingOut: boolean
  failed: boolean
}

// Only local development without sign-in supplies a null account.
export const AccountContext = createContext<Account | null | undefined>(undefined)

export function useAccess() {
  const account = useContext(AccountContext)
  if (account === undefined) throw new Error('useAccess must be used inside SessionGate.')
  const owner = account?.role === 'owner'
  const canViewUsage = account === null || owner

  function canOpen(page: Page) {
    if (page === 'management') return owner
    if (page === 'usage') return canViewUsage
    return true
  }

  return { account, owner, canViewUsage, canOpen }
}
