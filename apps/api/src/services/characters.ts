import { reservation } from '../../../shared/analysis-cost.js'
import {
  characterDetails,
  type ProfileInput,
  type VariantInput,
  type DraftRequest,
} from '../catalog/characters.js'
import type { Provider } from '../contracts/inference.js'
import { failure, success } from '../contracts/result.js'
import { model } from '../platform/openai/config.js'
import type { createCharacterRepository } from '../repositories/character-store.js'
import type { UsageRepository } from '../repositories/usage-store.js'
import { direct, type Dispatch } from './openai-dispatch.js'
import { chargeFor, failedCharge } from './usage.js'

export function createCharacterService(
  repository: ReturnType<typeof createCharacterRepository>,
  ledger: UsageRepository,
  provider: Provider,
  dispatch: Dispatch = direct,
) {
  async function save(input: ProfileInput) {
    const profile = await repository.save(input)
    if (!profile) return failure('not-found')
    return success(profile)
  }
  async function remove({ id }: { id: string }) {
    if (!(await repository.remove(id))) return failure('not-found')
    return success({ ok: true })
  }
  async function saveVariant(input: VariantInput) {
    const variant = await repository.saveVariant(input)
    if (!variant) return failure('not-found')
    return success(variant)
  }
  async function removeVariant({ id }: { id: string }) {
    if (!(await repository.removeVariant(id))) return failure('not-found')
    return success({ ok: true })
  }
  async function review({ stickerId, revisionId }: { stickerId: string; revisionId: string }) {
    if (!(await repository.review(stickerId, revisionId))) return failure('conflict')
    return success({ ok: true })
  }
  async function preview(input: DraftRequest) {
    const notes = await repository.draftNotes(input)
    if (!notes) return failure('not-found')
    return success({ estimatedMicros: reservation.analysis })
  }
  async function rejectDraft(reason: 'provider' | 'not-found' | 'budget') {
    await ledger.rejectDraft(reason)
    return failure(reason)
  }
  async function generate(input: DraftRequest) {
    const { draftCharacter } = provider
    if (!draftCharacter) return rejectDraft('provider')
    const notes = await repository.draftNotes(input)
    if (!notes) return rejectDraft('not-found')
    const id = await ledger.reserveDraft(model, reservation.analysis)
    if (!id) return rejectDraft('budget')
    const started = Date.now()
    let response
    try {
      response = await dispatch(id, () => draftCharacter(input.name, notes))
      characterDetails.parse(response.value)
    } catch (error) {
      await ledger.settleDraft(id, started, failedCharge('analysis', error, response))
      return failure('provider')
    }
    const charge = chargeFor('analysis', 'success', response)
    await ledger.settleDraft(id, started, charge)
    return success({ draft: response.value, costMicros: charge.cost })
  }
  return {
    list: repository.list,
    save,
    saveVariant,
    removeVariant,
    remove,
    assign: repository.assign,
    collection: repository.collection,
    bindings: repository.bindings,
    unreviewed: repository.unreviewed,
    review,
    preview,
    generate,
  }
}
