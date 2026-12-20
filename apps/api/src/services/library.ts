import type { createLibraryRepository } from '../repositories/library-store.js'
import { failure, success } from '../contracts/result.js'

export function createLibraryService(repository: ReturnType<typeof createLibraryRepository>) {
  // Clearing a set allows its next analysis to generate context again.
  async function updateContext(
    target: 'collection' | 'set',
    input: { id: string; context: string },
  ) {
    const { id, context } = input
    if (target === 'collection') {
      if (!(await repository.updateCollectionContext(id, context))) return failure('not-found')
      return success({ ok: true })
    }
    let source: 'pending' | 'manual' = 'pending'
    if (context) source = 'manual'
    if (!(await repository.updateSetContext(id, context, source))) return failure('not-found')
    return success({ ok: true })
  }

  async function followSet(input: { collectionId: string; setId: string; follow: boolean }) {
    if (input.follow) return repository.followSet(input.collectionId, input.setId)
    return repository.unfollowSet(input.collectionId, input.setId)
  }

  async function setMembership(input: {
    collectionId: string
    stickerId: string
    mode: 'include' | 'exclude' | 'inherit'
  }) {
    const { collectionId, stickerId, mode } = input
    if (mode === 'inherit') return repository.removeOverride(collectionId, stickerId)
    return repository.setOverride(collectionId, stickerId, mode)
  }

  async function inspectScope(collectionIds: string[]) {
    if (!collectionIds.length) return { selectionRequired: true, stickerIds: [] }
    const stickerIds = await repository.listEligibleStickerIds(collectionIds)
    return { selectionRequired: false, stickerIds }
  }

  async function setTags(id: string, tags: string[]) {
    const sticker = await repository.setTags(id, [...new Set(tags)])
    if (!sticker) return failure('not-found')
    return success(sticker)
  }

  return {
    listCollections: repository.listCollections,
    createCollection: repository.createCollection,
    listSets: repository.listSets,
    listStickers: repository.listStickers,
    syncStickers: repository.syncStickers,
    history: repository.history,
    updateContext,
    followSet,
    setMembership,
    listScopes: repository.listScopes,
    inspectScope,
    setTags,
  }
}
