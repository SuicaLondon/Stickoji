export type AssetStorage = {
  read(digest: string): Promise<Buffer>
  write?(digest: string, bytes: Buffer): Promise<void>
}

export class AssetUnavailable extends Error {}
