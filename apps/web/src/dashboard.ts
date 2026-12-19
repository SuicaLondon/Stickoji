import type { Sticker } from './types/api'

// Both hosted builds use preview mode. Paid actions require a separate production opt-in.
export const hostedDashboard = import.meta.env.MODE === 'preview'
export const canEditCatalog = !hostedDashboard || import.meta.env.VITE_CATALOG_EDITS === 'true'
export const stickerMediaEnabled =
  !hostedDashboard || import.meta.env.VITE_DASHBOARD_MEDIA === 'true'
export const canImportTelegram = canEditCatalog && stickerMediaEnabled
// Production uses the same bot for invitations and Telegram imports. Previews have neither.
export const hostedAdminAccess = hostedDashboard && canImportTelegram
export const hostedStickerAnalysis =
  hostedDashboard && canImportTelegram && import.meta.env.VITE_STICKER_ANALYSIS === 'true'

export function canAnalyzeSticker(sticker: Sticker | undefined) {
  if (!hostedDashboard) return true
  if (!hostedStickerAnalysis || !sticker?.telegramBacked) return false
  if (sticker.format === 'tgs') return true
  if (sticker.format === 'webm') return sticker.moving
  return sticker.format === 'webp' && !sticker.moving
}
