import { expect, it } from 'vitest'
import { editsBetween, withEdits } from './tag-edits'

it('applies your edits to tags that changed elsewhere', () => {
  const edits = editsBetween(['cat', 'wave'], ['cat', 'sleepy'])
  expect(withEdits(['cat', 'wave'], edits)).toEqual(['cat', 'sleepy'])
  expect(withEdits(['cat', 'wave', 'theirs'], edits)).toEqual(['cat', 'theirs', 'sleepy'])
  expect(withEdits(['wave'], edits)).toEqual(['sleepy'])
})

it('settles when someone else made the same edits', () => {
  const edits = editsBetween(['cat', 'wave'], ['cat', 'sleepy'])
  expect(withEdits(['sleepy', 'cat'], edits)).toEqual(['sleepy', 'cat'])
})

it('returns a tag you remove and add back to its place', () => {
  const removed = withEdits(['cat', 'wave'], editsBetween(['cat', 'wave'], ['wave']))
  const edits = editsBetween(['cat', 'wave'], [...removed, 'cat'])
  expect(withEdits(['cat', 'wave'], edits)).toEqual(['cat', 'wave'])
})
