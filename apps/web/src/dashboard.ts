// Both hosted builds use preview mode. Production opts into catalog edits separately
// from media so enabling one never starts background work or enables paid requests.
export const hostedDashboard = import.meta.env.MODE === 'preview'
export const canEditCatalog = !hostedDashboard || import.meta.env.VITE_CATALOG_EDITS === 'true'
export const stickerMediaEnabled =
  !hostedDashboard || import.meta.env.VITE_DASHBOARD_MEDIA === 'true'
export const canImportTelegram = canEditCatalog && stickerMediaEnabled
