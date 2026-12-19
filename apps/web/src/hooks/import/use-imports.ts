import { post } from '../../api/client'
import { keys } from '../../api/query-keys'
import { useAction } from '../app/use-action'

// Previewing asks Telegram for the set and stages up to three samples. Nothing is imported yet.
export const useTelegramPreview = () =>
  useAction((input: { link: string }) => post('/imports/telegram/preview', input), [])

// Confirming downloads the whole set, then saves it in one step. Collections list followed sets,
// so they refresh along with the library.
export const useTelegramConfirm = () =>
  useAction(
    (input: { id: string }) => post('/imports/telegram/confirm', input),
    [keys.stickers, keys.sets, keys.jobs, keys.scope, keys.collections],
  )
