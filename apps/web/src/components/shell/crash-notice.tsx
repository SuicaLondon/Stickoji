import { useI18n } from '../../hooks/app/use-i18n'
import { Button } from '../ui/button'
import { Notice } from '../ui/notice'

export function CrashNotice() {
  const { messages } = useI18n()
  return (
    <Notice
      tone="danger"
      action={
        <Button size="sm" onClick={() => window.location.reload()}>
          {messages.app.reload}
        </Button>
      }
    >
      {messages.app.crashed}
    </Notice>
  )
}
