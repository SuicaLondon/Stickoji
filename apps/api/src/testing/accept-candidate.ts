import { reviewRecord } from '../catalog/analysis-review.js'

export async function acceptCandidate(
  request: (path: string, body: object) => Promise<unknown>,
  id: string,
) {
  const [{ reviewId, baseRevisionId }] = reviewRecord
    .array()
    .parse(await request('/stickers/reviews', { id }))
  await request('/stickers/reviews/decide', {
    reviewId,
    baseRevisionId,
    stickerId: id,
    action: 'accept',
  })
}
