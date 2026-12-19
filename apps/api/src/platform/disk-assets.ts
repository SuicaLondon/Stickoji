import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { link, mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export function createDiskAssetStorage(directory: string) {
  return {
    read(digest: string) {
      return readFile(join(directory, digest), { flag: constants.O_RDONLY | constants.O_NOFOLLOW })
    },
    async write(digest: string, bytes: Buffer) {
      await mkdir(directory, { recursive: true, mode: 0o700 })
      const temp = join(directory, randomUUID())
      await writeFile(temp, bytes, { mode: 0o600, flag: 'wx' })
      try {
        // Readers see either the complete original or no file.
        await link(temp, join(directory, digest))
      } finally {
        await unlink(temp)
      }
    },
  }
}
