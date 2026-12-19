import type { Messages } from '../../locales/en'
import type { TelegramPreview } from '../../types/api'

type Translate = (template: string, values?: Record<string, string | number>) => string

// What the import does while its confirmation is pending. A saved set downloads nothing.
export function importingStatus(
  preview: TelegramPreview,
  m: Messages['import']['telegram'],
  t: Translate,
) {
  if (preview.alreadyImported) return m.reusing
  return t(m.saving, { count: preview.stickerCount })
}
