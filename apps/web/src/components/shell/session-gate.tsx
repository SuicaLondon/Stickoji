import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Activity,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from 'react'
import { abortRequests, accessDenied, get, logout, sessionExpired } from '../../api/client'
import { keys } from '../../api/query-keys'
import { AccountContext } from '../../hooks/app/use-access'
import { useI18n } from '../../hooks/app/use-i18n'
import type { GetResponse } from '../../types/api'
import { SignIn } from './sign-in'

type Session = GetResponse<'/auth/session'>
const signedOut: Session = { mode: 'telegram', account: null }

export function SessionGate({ children }: { children: ReactNode }) {
  const client = useQueryClient()
  const tabs = useRef<BroadcastChannel | null>(null)
  const [checking, startCheck] = useTransition()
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
      // A tab returning from Telegram may have replaced the shared cookie.
      // Announce only the initial load, so rechecks never echo across tabs.
      if (!previous && current.mode === 'telegram') tabs.current?.postMessage('check')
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
    window.history.replaceState(window.history.state, '', '/')
    if (expired) setStatus('expired')
    else setStatus('idle')
  }

  const expire = useEffectEvent(() => endSession(true))
  const recheck = useEffectEvent(() => {
    startCheck(async () => {
      await session.refetch()
    })
  })
  useEffect(() => {
    const onExpired = () => expire()
    const onDenied = () => recheck()
    const onRestore = (event: PageTransitionEvent) => {
      if (event.persisted) recheck()
    }
    if ('BroadcastChannel' in window) {
      tabs.current = new BroadcastChannel('stickoji:session')
      tabs.current.onmessage = ({ data }) => {
        if (data === 'logout') expire()
        if (data === 'check') recheck()
      }
    }
    window.addEventListener(sessionExpired, onExpired)
    window.addEventListener(accessDenied, onDenied)
    window.addEventListener('pageshow', onRestore)
    return () => {
      tabs.current?.close()
      tabs.current = null
      window.removeEventListener(sessionExpired, onExpired)
      window.removeEventListener(accessDenied, onDenied)
      window.removeEventListener('pageshow', onRestore)
    }
  }, [])

  async function signOut() {
    setStatus('busy')
    try {
      await logout()
      tabs.current?.postMessage('logout')
      endSession(false)
    } catch {
      setStatus('failed')
    }
  }

  const loading = (
    <main role="status" className="grid min-h-dvh place-items-center text-muted">
      {messages.common.loading}
    </main>
  )
  if (session.isPending) return loading
  if (session.isError || !session.data) return <SignIn retry={() => void session.refetch()} />
  const { account, mode } = session.data
  if (mode === 'local')
    return <AccountContext.Provider value={null}>{children}</AccountContext.Provider>
  if (!account) return <SignIn expired={status === 'expired'} />
  let visibility: 'visible' | 'hidden' = 'visible'
  if (checking) visibility = 'hidden'
  return (
    <AccountContext.Provider
      key={`${account.userId}/${account.role}`}
      value={{ ...account, signOut, signingOut: status === 'busy', failed: status === 'failed' }}
    >
      {checking && loading}
      {/* Hide the dashboard and its dialogs while checking, but keep drafts for the same user. */}
      <Activity mode={visibility}>{children}</Activity>
    </AccountContext.Provider>
  )
}
