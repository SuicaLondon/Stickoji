import type { AnalysisContext } from '../contracts/inference.js'
import type { ContextRepository } from '../repositories/context-store.js'

export async function analysisContext(
  repository: ContextRepository,
  stickerId: string,
  frames?: (digest: string) => Promise<Buffer[]>,
) {
  const { sets, collections, candidates } = await repository.hints(stickerId)
  const context: AnalysisContext = {
    sets: sets.map(({ name, context, source }) => ({ name, context, source })),
    collections,
  }
  if (candidates.length) context.candidates = candidates
  if (!frames) return { context }
  const pending = sets.find((set) => set.source === 'pending')
  if (pending) {
    const samples: Buffer[] = []
    for (const { digest } of await repository.referenceDigests(pending.id, stickerId)) {
      // Unavailable reference frames do not prevent analysis of the target.
      const [image] = await frames(digest).catch(() => [])
      if (image) samples.push(image)
    }
    context.generate = { name: pending.name, samples }
  }
  return { context, setId: pending?.id }
}
