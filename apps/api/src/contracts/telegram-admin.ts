import type { AnalysisConfirmation } from '../catalog/analysis-batch.js'

export type CollectionImpact = {
  name: string
  hasContext: boolean
  sets: number
  stickers: number
  rules: number
  subscriptions: number
  characters: number
  fingerprint: string
}

export type Target = { kind: 'set'; id: string } | { kind: 'sticker'; id: string }
export type List =
  | { kind: 'collections'; target?: Target; page?: number }
  | { kind: 'sets'; collectionId?: string; page?: number }
  | { kind: 'stickers'; setId?: string; collectionId?: string; all?: boolean; page?: number }
export type Detail = Target & { collectionId?: string; back?: List }
export type Rule = 'include' | 'exclude' | 'inherit'
export type CatalogAction =
  | { kind: 'home' }
  | { kind: 'new'; name: string }
  | List
  | Detail
  | { kind: 'collection'; id: string; page?: number }
  | { kind: 'follow'; target: Detail; collectionId: string; follow: boolean }
  | { kind: 'membership'; target: Detail; collectionId: string; mode: Rule }
  | { kind: 'delete'; id: string }
  | { kind: 'confirm-delete' | 'remove'; id: string; impact: CollectionImpact }

export type ReviewScope = { setId?: string; stickerId?: string }
type Request = { type: 'sticker' | 'set'; id: string; reanalyze: boolean }
export type Snapshot = { scope: ReviewScope; ids: string[] }
export type Decision = Snapshot & {
  kind: 'decide'
  choice: 'accept' | 'keep'
  all: boolean
  confirmed?: boolean
}
export type AnalysisAction =
  | ({ kind: 'analyze' } & Request)
  | ({ kind: 'confirm-analysis' } & Request & AnalysisConfirmation)
  | ({ kind: 'reviews' } & ReviewScope)
  | ({ kind: 'review'; page?: number } & Snapshot)
  | Decision

export type AdminGrant = { userId: string; grantId: string }
export type AdminAction = CatalogAction | AnalysisAction
export type AdminMenu = {
  text: string
  rows: { text: string; action: AdminAction }[][]
  stickerFileId?: string
}

export type AdminState = {
  chatId: number
  updateId: number
  grant?: AdminGrant
  messageId: number
  nonce: string
  actions: AdminAction[]
}
