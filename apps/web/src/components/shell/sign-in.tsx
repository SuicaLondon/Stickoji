import { Send } from 'lucide-react'
import { hostedAdminAccess, hostedDashboard } from '../../dashboard'
import { useI18n } from '../../hooks/app/use-i18n'
import { useRoute } from '../../hooks/app/use-route'
import { Button } from '../ui/button'
import { ButtonLink } from '../ui/button-link'
import { Notice } from '../ui/notice'
import { Panel } from '../ui/panel'
import { LanguageSwitch } from './language-switch'

export function SignIn({ retry, expired }: { retry?: () => void; expired?: boolean }) {
  const { messages } = useI18n()
  const { page } = useRoute()
  let loginHref = '/api/auth/login'
  if (page === 'collections') loginHref += '?next=collections'
  const m = messages.management
  let hint = m.ownersOnly
  if (hostedAdminAccess) hint = m.adminSignIn
  const result = new URLSearchParams(window.location.search).get('login')
  let error: string | undefined
  if (result === 'denied') error = m.denied
  if (result === 'failed') error = m.invalid
  if (expired) error = m.expired
  if (retry) {
    error = messages.app.apiDown
    if (hostedDashboard) error = messages.app.previewDown
  }
  return (
    <main className="grid min-h-dvh place-items-center px-5 py-8">
      <Panel className="grid w-full max-w-3xl overflow-hidden md:grid-cols-2">
        <div className="flex flex-col bg-cover px-5 py-4 text-paper md:p-8">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 font-display text-heading">
              <img src="/art/stickoji.png" alt="" className="size-10 sticker-float" />
              {messages.app.name}
            </span>
            <LanguageSwitch />
          </div>
          <img
            src="/art/album.webp"
            alt=""
            className="mx-auto my-auto w-40 sticker-float md:w-64"
          />
        </div>
        <div className="flex flex-col justify-center gap-8 p-6 md:p-10">
          <div className="space-y-3">
            <h1 className="font-display text-display">{m.signIn}</h1>
            <p className="text-pretty text-muted">{hint}</p>
          </div>
          {error && <Notice tone="danger">{error}</Notice>}
          {retry && (
            <Button variant="primary" onClick={retry}>
              {messages.app.retry}
            </Button>
          )}
          {!retry && (
            <ButtonLink variant="primary" href={loginHref}>
              <Send aria-hidden className="size-4" />
              {m.telegram}
            </ButtonLink>
          )}
        </div>
      </Panel>
    </main>
  )
}
