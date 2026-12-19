const shortNamePattern = /^[a-z0-9_]{1,64}$/i

export function parseStickerSetLink(link: string) {
  const text = link.trim()
  const web = /^(?:https:\/\/)?t\.me\/addstickers\/([a-z0-9_]+)\/?$/i.exec(text)
  const deep = /^tg:\/\/addstickers\?set=([a-z0-9_]+)$/i.exec(text)
  const name = (web ?? deep)?.[1]
  if (!name || !shortNamePattern.test(name)) return null
  return name
}

export type TelegramStickerFile = {
  fileId: string
  uniqueId: string
}

export type StagedTelegramSticker = TelegramStickerFile & {
  digest: string
  format: string
  moving: boolean
}

export type TelegramSnapshot = {
  previewScope?: string
  shortName: string
  name: string
  files: TelegramStickerFile[]
  samples: StagedTelegramSticker[]
}
