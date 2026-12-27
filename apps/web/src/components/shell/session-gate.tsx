import { useQueries, useQuery, useQueryClient, type Query } from '@tanstack/react-query'
import {
  Activity,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from 'react'
import {
  abortRequests,
  accessDenied,
  get,
  logout,
  sessionExpired,
  setAccount,
} from '../../api/client'
import { keys } from '../../api/query-keys'
import { AccountContext } from '../../hooks/app/use-access'
import { useEscape } from '../../hooks/app/use-escape'
import { useI18n } from '../../hooks/app/use-i18n'
import { useModal } from '../../hooks/app/use-modal'
import type { GetResponse } from '../../types/api'
import { SignIn } from './sign-in'

type Session = GetResponse<'/auth/session'>
const signedOut: Session = { mode: 'telegram', account: null }
// All that the dashboard has read. The session is read by the gate itself.
const dashboardData = { predicate: ({ queryKey }: Query) => queryKey[0] !== keys.session[0] }

// Covers the dashboard after a check that failed. A dialog left open in the hidden dashboard blocks
// everything except a dialog opened after it, so this has to be one.
function Unreachable({ retry }: { retry: () => void }) {
  const { messages } = useI18n()
  const cached = useQueryClient().getQueryCache().findAll(dashboardData)
  const { dialog } = useModal()
  // Escape could close the dialogs underneath as well, with the edits they hold.
  useEscape(true, () => {})
  // The dialog opens on its first control, the language list, which the rest of what the admin was
  // typing would change.
  useEffect(() => dialog.current?.querySelector('button')?.focus(), [dialog])
  // The hidden dashboard uses no data, and data that nothing uses is dropped after five minutes.
  // The forms that need it would then start over.
  useQueries({ queries: cached.map(({ queryKey }) => ({ queryKey, enabled: false, gcTime: 0 })) })
  return (
    <dialog
      ref={dialog}
      aria-label={messages.management.signIn}
      onClose={() => dialog.current?.showModal()}
      className="size-full max-h-none max-w-none bg-transparent p-0 text-ink backdrop:bg-transparent"
    >
      <SignIn retry={retry} />
    </dialog>
  )
}

export function SessionGate({ children }: { children: ReactNode }) {
  const client = useQueryClient()
  const tabs = useRef<BroadcastChannel | null>(null)
  const [checking, startCheck] = useTransition()
  const { messages } = useI18n()
  const [status, setStatus] = useState<'idle' | 'busy' | 'failed' | 'expired'>('idle')

  function clearPrivateData() {
    abortRequests()
    client.removeQueries(dashboardData)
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
  const account = session.data?.account
  // A change names the account whose page it comes from, so this follows the page and not the check.
  // The requests of a new page start in its effects, which run after this.
  useLayoutEffect(() => setAccount(account?.userId))

  function endSession(expired: boolean) {
    void client.cancelQueries()
    clearPrivateData()
    setAccount(undefined)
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
  let retry: (() => void) | undefined
  if (session.isError) retry = () => void session.refetch()
  if (!account && session.data?.mode !== 'local')
    return <SignIn retry={retry} expired={status === 'expired'} />
  let cover: ReactNode
  if (retry) cover = <Unreachable retry={retry} />
  if (checking && account) cover = loading
  let visibility: 'visible' | 'hidden' = 'visible'
  if (cover) visibility = 'hidden'
  let access = null
  if (account)
    access = { ...account, signOut, signingOut: status === 'busy', failed: status === 'failed' }
  return (
    <AccountContext.Provider key={`${account?.userId}/${account?.role}`} value={access}>
      {cover}
      {/* Hide the dashboard and its dialogs until the account is confirmed, but keep drafts for
          the same user. */}
      <Activity mode={visibility}>{children}</Activity>
    </AccountContext.Provider>
  )
}
