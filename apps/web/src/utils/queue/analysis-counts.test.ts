import { expect, it } from 'vitest'
import { job, sticker, stickerSet } from '../../testing/fixtures'
import { countAnalysis, coveredStickers, type AnalysisScope } from './analysis-counts'

const catalog = {
  stickers: ['a', 'b', 'c', 'loose'].map((id) => sticker(id)),
  sets: [stickerSet('cats', ['c', 'a', 'loose'])],
  scopes: new Map([
    ['daily', new Set(['a', 'b'])],
    ['picks', new Set(['c'])],
    ['empty', new Set<string>()],
  ]),
}
const covered = (type: AnalysisScope['type'], id: string) =>
  coveredStickers({ type, id }, catalog).map((item) => item.id)

it('covers the members of one collection', () => {
  expect(covered('collection', 'daily')).toEqual(['a', 'b'])
  expect(covered('collection', 'empty')).toEqual([])
})

it('covers the stickers of a set, or one sticker, even outside collections', () => {
  expect(covered('set', 'cats')).toEqual(['a', 'c', 'loose'])
  expect(covered('set', 'missing')).toEqual([])
  expect(covered('sticker', 'c')).toEqual(['c'])
  expect(covered('sticker', 'loose')).toEqual(['loose'])
})

const none = { analyzed: 0, queued: 0, failed: 0, ready: 0 }
const done = sticker('done', { active_revision: 'r1' })

it('counts stickers by the state of their analysis', () => {
  const stickers = [done, sticker('waiting'), sticker('paused'), sticker('broken'), sticker('new')]
  const jobs = new Map([
    ['done', job('1', { state: 'completed' })],
    ['waiting', job('2', { state: 'running' })],
    ['paused', job('3', { state: 'paused' })],
    ['broken', job('4', { state: 'failed' })],
  ])
  expect(countAnalysis(stickers, jobs)).toEqual({
    analyzed: 1,
    queued: 2,
    failed: 1,
    ready: 1,
    total: 5,
    finished: false,
  })
})

it('is finished once every sticker has an analysis, but not without stickers', () => {
  expect(countAnalysis([done], new Map())).toEqual({
    ...none,
    analyzed: 1,
    total: 1,
    finished: true,
  })
  expect(countAnalysis([], new Map())).toEqual({ ...none, total: 0, finished: false })
})

// A reanalysis keeps the active revision until it succeeds.
it('stays finished while an analyzed sticker is analyzed again', () => {
  const again = new Map([['done', job('5', { state: 'queued' })]])
  expect(countAnalysis([done], again)).toEqual({ ...none, queued: 1, total: 1, finished: true })
})
