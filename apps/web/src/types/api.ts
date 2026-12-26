// Aliases over the generated OpenAPI types. Regenerate openapi.ts with `pnpm gen:api`.
import type { paths } from './openapi'

type Success<T> = T extends {
  responses: { 200: { content: { 'application/json': infer Body } } }
}
  ? Body
  : never

export type GetPath = { [P in keyof paths]: paths[P]['get'] extends never ? never : P }[keyof paths]
export type PostPath = {
  [P in keyof paths]: paths[P]['post'] extends {
    requestBody?: { content: { 'application/json': unknown } }
  }
    ? P
    : never
}[keyof paths]
export type GetResponse<P extends GetPath> = Success<paths[P]['get']>
export type PostResponse<P extends PostPath> = Success<paths[P]['post']>
export type PostBody<P extends PostPath> = paths[P]['post'] extends {
  requestBody?: { content: { 'application/json': infer Body } }
}
  ? Body
  : never

export type Sticker = GetResponse<'/stickers'>[number]
// What every artwork renderer needs, shared by stickers and Telegram samples.
export type Artwork = Pick<Sticker, 'digest' | 'format' | 'moving'>
export type StickerSet = GetResponse<'/sets'>[number]
export type Collection = GetResponse<'/collections'>[number]
export type Job = GetResponse<'/jobs'>[number]
export type JobState = Job['state']
export type RetryRequest = PostBody<'/jobs/retry'>
export type JobAction = RetryRequest['action']
export type Revision = PostResponse<'/stickers/history'>[number]
export type Analysis = Revision['data']
export type Usage = GetResponse<'/usage'>
export type UsageRow = Usage['daily'][number]
export type HeldCharge = Usage['held'][number]
export type Settings = GetResponse<'/settings'>
export type TelegramPreview = PostResponse<'/imports/telegram/preview'>
export type TelegramSample = TelegramPreview['samples'][number]
export type TelegramReceipt = PostResponse<'/imports/telegram/confirm'>
export type SearchResponse = PostResponse<'/search'>
export type Panel = SearchResponse['panels'][number]
export type SearchMode = Panel['mode']
export type SearchRequestMode = PostBody<'/search'>['mode']
export type Character = GetResponse<'/characters'>[number]
export type Variant = PostResponse<'/characters/variants'>
export type VariantInput = PostBody<'/characters/variants'>
export type CharacterInput = PostBody<'/characters'>
export type CharacterUpdate = PostBody<'/characters/update'>
export type CharacterBinding = GetResponse<'/characters/bindings'>[number]
export type BindingMode = PostBody<'/characters/stickers'>['mode']
export type Unidentified = GetResponse<'/characters/unidentified'>[number]
export type CharacterDraft = PostResponse<'/characters/draft'>['draft']
export type DraftRequest = PostBody<'/characters/draft/preview'>
export type ToolMode = Panel['tools'][number]['mode']
