import type { Sticker } from './types/api'

// Both hosted builds use preview mode. Paid actions require a separate production opt-in.
export const hostedDashboard = import.meta.env.MODE === 'preview'
export const canEditCatalog = !hostedDashboard || import.meta.env.VITE_CATALOG_EDITS === 'true'
export const stickerMediaEnabled =
  !hostedDashboard || import.meta.env.VITE_DASHBOARD_MEDIA === 'true'
export const canImportTelegram = canEditCatalog && stickerMediaEnabled
export const hostedStickerAnalysis =
  hostedDashboard && canImportTelegram && import.meta.env.VITE_STICKER_ANALYSIS === 'true'

export function canAnalyzeSticker(sticker: Sticker | undefined) {
  if (!hostedDashboard) return true
  return (
    hostedStickerAnalysis &&
    sticker?.telegramBacked === true &&
    sticker.format === 'webp' &&
    !sticker.moving
  )
}
