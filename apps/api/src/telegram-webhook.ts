import { createTelegramClient } from './platform/telegram/client.js'
import { webhookPath, webhookSecret } from './platform/telegram/webhook.js'

// Run explicitly after deploying. Building a PR or starting a server never changes delivery.
async function configure() {
  const [action, origin] = process.argv.slice(2)
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim()
  const url = URL.parse(origin ?? '')
  if (
    !token ||
    !url ||
    url.protocol !== 'https:' ||
    url.origin !== origin ||
    !['status', 'enable', 'disable'].includes(action)
  ) {
    console.error(
      'Use pnpm telegram:webhook <status|enable|disable> https://your-production-domain with TELEGRAM_BOT_TOKEN set.',
    )
    process.exitCode = 1
    return
  }
  const target = origin + webhookPath
  const client = createTelegramClient(token)
  const previous = await client.webhookInfo()
  if (previous.url && previous.url !== target) {
    console.error('Another endpoint receives these updates. No changes made.')
    process.exitCode = 1
    return
  }
  if (action === 'enable') {
    const secret = webhookSecret(token)
    // Probe the deployed handler before switching delivery. This update has no sender.
    const probe = await fetch(target, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret },
      body: JSON.stringify({ update_id: 0 }),
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    })
    if (probe.status === 409) {
      console.error(
        'This database uses managed AI keys. The hosted bot cannot use its environment key.',
      )
      process.exitCode = 1
      return
    }
    if (probe.status !== 204) throw new Error('Webhook probe failed.')
    await client.setWebhook(target, secret)
  }
  if (action === 'disable' && previous.url === target) await client.deleteWebhook()
  const current = await client.webhookInfo()
  console.log('Configured for this endpoint:', current.url === target)
  console.log('Pending updates:', current.pending_update_count)
  if (current.last_error_date)
    console.log('Last delivery error:', new Date(current.last_error_date * 1000).toISOString())
  if ((action === 'enable' && current.url !== target) || (action === 'disable' && current.url))
    process.exitCode = 1
}

configure().catch(() => {
  console.error(
    'Could not verify Telegram delivery. Check the deployment and run status before retrying.',
  )
  process.exitCode = 1
})
