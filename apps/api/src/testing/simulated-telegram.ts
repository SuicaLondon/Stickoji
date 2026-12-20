// Test-only stand-in for the Telegram Bot API, used by the browser suite. Sets are synthetic
// sticker faces, and some set names trigger the failures the dashboard must explain.
import sharp from 'sharp'
import {
  TelegramApiError,
  type createTelegramClient,
  type TelegramStickerSet,
} from '../platform/telegram/client.js'

type Client = Pick<ReturnType<typeof createTelegramClient>, 'getStickerSet' | 'downloadSticker'>

type Pack = { title: string; type?: TelegramStickerSet['sticker_type']; colors: string[] }

// Each face's color decides the simulated analysis (see e2e-server), so a set analyzes
// predictably. Every face is unique, so no two stickers share a digest.
const packs: Record<string, Pack> = {
  e2e_garden_by_stickoji_bot: {
    title: 'Garden Friends',
    colors: ['#3fa34d', '#e0457b', '#f2b61f', '#2f7fd6', '#8a5ad6'],
  },
  e2e_cleared_by_stickoji_bot: { title: 'Cleared Pals', colors: ['#f2c12e', '#2f6fd6'] },
  e2e_flaky_by_stickoji_bot: {
    title: 'Flaky Weather',
    colors: ['#14a394', '#d6402f', '#f0a020', '#5a7bd8'],
  },
  e2e_emoji_by_stickoji_bot: { title: 'Emoji Only', type: 'custom_emoji', colors: ['#f2c12e'] },
}

const flaky = 'e2e_flaky_by_stickoji_bot'

function seed(text: string) {
  let value = 7
  for (const char of text) value = (value * 31 + char.charCodeAt(0)) % 997
  return value
}

function face(color: string, variant: number) {
  const smile = 150 + (variant % 12) * 3
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
    <rect x="24" y="32" width="208" height="192" rx="88" fill="${color}"/>
    <circle cx="96" cy="112" r="14" fill="#2b1d14"/>
    <circle cx="160" cy="112" r="14" fill="#2b1d14"/>
    <path d="M96 148 Q128 ${smile} 160 148" stroke="#2b1d14" stroke-width="10" fill="none" stroke-linecap="round"/>
  </svg>`
  return sharp(Buffer.from(svg)).webp({ lossless: true }).toBuffer()
}

// The flaky set fails its first metadata request and the first download of its last sticker,
// once per server, so the dashboard's retries run against real API errors.
export function simulatedTelegram(): Client {
  let failSet = true
  let failDownload = true
  const images = new Map<string, Promise<Buffer>>()

  return {
    async getStickerSet(name) {
      const key = name.toLowerCase()
      const pack = packs[key]
      if (!pack) throw new TelegramApiError('getStickerSet', 400)
      if (key === flaky && failSet) {
        failSet = false
        throw new TelegramApiError('getStickerSet')
      }
      return {
        name: key,
        title: pack.title,
        sticker_type: pack.type ?? 'regular',
        stickers: pack.colors.map((_, index) => ({
          file_id: `${key}:${index}`,
          file_unique_id: `${key}-${index}`,
          is_animated: false,
          is_video: false,
        })),
      }
    },

    async downloadSticker(fileId) {
      const [key = '', position = ''] = fileId.split(':')
      const index = Number(position)
      const color = packs[key]?.colors[index]
      if (!color) throw new TelegramApiError('downloadSticker', 404)
      if (key === flaky && index === packs[key].colors.length - 1 && failDownload) {
        failDownload = false
        throw new TelegramApiError('downloadSticker')
      }
      let image = images.get(fileId)
      if (!image) {
        image = face(color, seed(fileId))
        images.set(fileId, image)
      }
      return image
    },
  }
}
