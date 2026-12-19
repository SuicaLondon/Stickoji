import { expect, it } from 'vitest'
import { toggled } from './list'

it('adds a missing item at the end and removes a present one', () => {
  expect(toggled(['a', 'b'], 'c')).toEqual(['a', 'b', 'c'])
  expect(toggled(['a', 'b', 'c'], 'b')).toEqual(['a', 'c'])
})
