import { Check, Copy } from 'lucide-react'
import { useRef, useState } from 'react'
import { useI18n } from '../../../hooks/app/use-i18n'
import type { PostResponse } from '../../../types/api'
import { formatDate } from '../../../utils/i18n/format'
import { Button } from '../../ui/button'
import { Input } from '../../ui/input'
import { SheetDialog } from '../../ui/sheet-dialog'

export type Invitation = PostResponse<'/admins/invitations/create'>

export function Expires({ time }: { time: string }) {
  const { messages, t, locale } = useI18n()
  const local = formatDate(time, locale)
  return (
    <time dateTime={time} className="text-small text-muted">
      {t(messages.management.expires, { time: local })}
    </time>
  )
}

export function InvitationDialog({
  invitation,
  onClose,
}: {
  invitation: Invitation
  onClose: () => void
}) {
  const { messages } = useI18n()
  const m = messages.management
  const input = useRef<HTMLInputElement>(null)
  const [copy, setCopy] = useState<'ready' | 'copied' | 'failed'>('ready')
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(invitation.link)
      setCopy('copied')
    } catch {
      input.current?.select()
      setCopy('failed')
    }
  }
  return (
    <SheetDialog
      title={m.invitation}
      width="md"
      status={<Expires time={invitation.expiresAt} />}
      onClose={onClose}
      footer={(close) => (
        <>
          <Button onClick={close}>{m.done}</Button>
          <Button variant="primary" onClick={copyLink} aria-live="polite">
            {copy === 'copied' && (
              <>
                <Check aria-hidden className="size-4" />
                {m.copied}
              </>
            )}
            {copy !== 'copied' && (
              <>
                <Copy aria-hidden className="size-4" />
                {m.copy}
              </>
            )}
          </Button>
        </>
      )}
    >
      <p>
        {m.share} {m.duration}
      </p>
      <Input
        ref={input}
        aria-label={m.invitation}
        readOnly
        autoComplete="off"
        value={invitation.link}
        onFocus={(event) => event.target.select()}
      />
      <p className="text-small text-muted">{m.once}</p>
      {copy === 'failed' && (
        <p role="alert" className="text-danger">
          {m.copyFailed}
        </p>
      )}
    </SheetDialog>
  )
}
