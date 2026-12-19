import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useEffectEvent, useState, type ReactNode } from 'react'
import { abortRequests, get, logout, sessionExpired } from '../../api/client'
import { keys } from '../../api/query-keys'
import { AccountContext } from '../../hooks/app/use-access'
import { useI18n } from '../../hooks/app/use-i18n'
import type { GetResponse } from '../../types/api'
import { SignIn } from './sign-in'

type Session = GetResponse<'/auth/session'>
const signedOut: Session = { mode: 'telegram', account: null }

export function SessionGate({ children }: { children: ReactNode }) {
  const client = useQueryClient()
  const { messages } = useI18n()
  const [status, setStatus] = useState<'idle' | 'busy' | 'failed' | 'expired'>('idle')

  function clearPrivateData() {
    abortRequests()
    client.removeQueries({ predicate: (query) => query.queryKey[0] !== keys.session[0] })
    client.getMutationCache().clear()
  }

  const session = useQuery({
    queryKey: keys.session,
    queryFn: async () => {
      const current = await get('/auth/session')
      const previous = client.getQueryData<Session>(keys.session)
      if (
        previous &&
        (previous.account?.userId !== current.account?.userId ||
          previous.account?.role !== current.account?.role)
      )
        clearPrivateData()
      return current
    },
  })

  function endSession(expired: boolean) {
    void client.cancelQueries()
    clearPrivateData()
    client.setQueryData(keys.session, signedOut)
    window.history.replaceState(null, '', '/')
    if (expired) setStatus('expired')
    else setStatus('idle')
  }

  const expire = useEffectEvent(() => endSession(true))
  useEffect(() => {
    const onExpired = () => expire()
    window.addEventListener(sessionExpired, onExpired)
    return () => window.removeEventListener(sessionExpired, onExpired)
  }, [])

  async function signOut() {
    setStatus('busy')
    try {
      await logout()
      endSession(false)
    } catch {
      setStatus('failed')
    }
  }

  if (session.isPending)
    return (
      <main role="status" className="grid min-h-dvh place-items-center text-muted">
        {messages.common.loading}
      </main>
    )
  if (!session.data) return <SignIn retry={() => void session.refetch()} />
  const { account, mode } = session.data
  if (mode === 'local')
    return <AccountContext.Provider value={null}>{children}</AccountContext.Provider>
  if (!account) return <SignIn expired={status === 'expired'} />
  return (
    <AccountContext.Provider
      key={`${account.userId}/${account.role}`}
      value={{ ...account, signOut, signingOut: status === 'busy', failed: status === 'failed' }}
    >
      {children}
    </AccountContext.Provider>
  )
}
