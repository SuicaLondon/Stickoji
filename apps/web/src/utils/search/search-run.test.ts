import { expect, it } from 'vitest'
import type { Panel } from '../../types/api'
import {
  foundBy,
  mergeRun,
  runPanels,
  scopeKey,
  searchKey,
  staleness,
  type SearchRun,
} from './search-run'

const panel = (mode: Panel['mode'], elapsedMs = 1): Panel => ({
  mode,
  actualMode: mode,
  status: 'ok',
  message: null,
  results: [],
  elapsedMs,
  providerCalls: 0,
  inputTokens: null,
  outputTokens: null,
  costMicros: null,
  toolLimit: 5,
  tools: [],
})

// Without a cast, the run's characters are unknown.
const run = (query: string, panels: Panel[], scope = 'a,b', cast?: string): SearchRun => ({
  query,
  scope,
  cast,
  panels: runPanels(panels),
})

it('keys a scope by its sorted collection IDs', () => {
  expect(scopeKey(['b', 'a'])).toBe('a,b')
  expect(scopeKey([])).toBe('')
})

it('adds a single-mode rerun to the earlier panels of the same search', () => {
  const previous = run('cat', [panel('text'), panel('vector')])
  const merged = mergeRun(previous, run('cat', [panel('vector', 9)]), 'vector')
  expect(Object.keys(merged.panels)).toEqual(['text', 'vector'])
  expect(merged.panels.vector?.elapsedMs).toBe(9)
})

it('starts over for a comparison, a new query or a new scope', () => {
  const previous = run('cat', [panel('text')])
  const compare = run('cat', [panel('vector')])
  expect(mergeRun(previous, compare, 'compare')).toBe(compare)
  expect(mergeRun(previous, run('dog', [panel('vector')]), 'vector').panels.text).toBeUndefined()
  expect(mergeRun(previous, run('cat', [panel('vector')], 'a'), 'vector').scope).toBe('a')
  expect(mergeRun(undefined, compare, 'vector')).toBe(compare)
})

// A name typed into the query narrows search as a chosen character does, so this holds with no
// character chosen too.
it('starts over when the characters in the scope changed, or were unknown for one run', () => {
  const previous = run('mochi', [panel('text'), panel('description')], 'a,b|', 'mochi:s1,s2')
  const fresh = mergeRun(previous, run('mochi', [panel('text', 9)], 'a,b|', 'mochi:s2'), 'text')
  expect(Object.keys(fresh.panels)).toEqual(['text'])
  expect(fresh.cast).toBe('mochi:s2')
  const known = mergeRun(previous, run('mochi', [panel('text', 9)], 'a,b|', undefined), 'text')
  expect(Object.keys(known.panels)).toEqual(['text'])
  const unknown = run('mochi', [panel('description')], 'a,b|', undefined)
  const both = mergeRun(unknown, run('mochi', [panel('text')], 'a,b|', undefined), 'text')
  expect(Object.keys(both.panels)).toEqual(['description', 'text'])
})

it('says why results are stale: the query or scope, or the characters in the scope', () => {
  const current = run('cat', [panel('text')], 'a,b', 'mochi:s1,s2')
  expect(staleness(undefined, 'cat', 'a,b', '')).toBeNull()
  expect(staleness(current, ' cat ', 'a,b', 'mochi:s1,s2')).toBeNull()
  expect(staleness(current, 'dog', 'a,b', 'mochi:s1,s2')).toBe('inputs')
  expect(staleness(current, 'cat', 'a', 'mochi:s1,s2')).toBe('inputs')
  expect(staleness(current, 'cat', 'a,b', 'mochi:s2')).toBe('cast')
  // Characters that could not load say nothing about a change.
  expect(staleness(current, 'cat', 'a,b', undefined)).toBeNull()
  expect(staleness(run('cat', [], 'a,b', undefined), 'cat', 'a,b', 'mochi:s2')).toBeNull()
})

it('lists the modes that found each sticker once all four have answered', () => {
  const result = (id: string) => ({ id, score: 1, text: '', description: '' })
  const panels = [
    { ...panel('agent'), results: [result('a')] },
    { ...panel('text'), results: [result('a'), result('b')] },
    panel('vector'),
  ]
  expect(foundBy(run('cat', panels)).size).toBe(0)
  const found = foundBy(run('cat', [...panels, panel('description')]))
  expect(Object.fromEntries(found)).toEqual({ a: ['text', 'agent'], b: ['text'] })
  expect(foundBy(undefined).size).toBe(0)
})

it('keys a search by its collections and required characters in any order', () => {
  expect(searchKey(['b', 'a'], [])).toBe('a,b|')
  expect(searchKey(['a', 'b'], ['tofu', 'mochi'])).toBe(searchKey(['b', 'a'], ['mochi', 'tofu']))
  expect(searchKey(['a'], ['mochi'])).not.toBe(searchKey(['a'], []))
})
