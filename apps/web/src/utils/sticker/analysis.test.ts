import { expect, it } from 'vitest'
import { job, sticker } from '../../testing/fixtures'
import { stickerStatus } from './analysis'

it('takes the state of an open job before the analysis state', () => {
  const analyzed = sticker('a', { active_revision: 'r1' })
  expect(stickerStatus(analyzed, job('1', { state: 'held' }))).toBe('held')
  expect(stickerStatus(analyzed, job('1', { state: 'completed' }))).toBe('analyzed')
  expect(stickerStatus(sticker('b'), undefined)).toBe('unanalyzed')
})
