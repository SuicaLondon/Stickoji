import { describe, expect, it } from 'vitest'
import { previewPosition } from './preview-position'

const card = { width: 384, gap: 12 }
const desktop = { width: 1440, height: 900 }
const inspector = { left: 992, width: 416 }
const name = (top: number) => ({ top, bottom: top + 20 })

describe('previewPosition', () => {
  it('floats beside the panel, level with a name in the upper half', () => {
    expect(previewPosition(name(200), inspector, desktop, card)).toEqual({
      width: 384,
      right: 460,
      top: 200,
    })
  })

  it('lines up with the bottom of a name in the lower half', () => {
    expect(previewPosition(name(600), inspector, desktop, card)).toEqual({
      width: 384,
      right: 460,
      bottom: 280,
    })
  })

  it('needs room for the whole card and both gaps beside the panel', () => {
    expect(previewPosition(name(200), { ...inspector, left: 408 }, desktop, card).right).toBe(1044)
    expect(previewPosition(name(200), { ...inspector, left: 407 }, desktop, card)).toEqual({
      width: 392,
      left: 419,
      top: 226,
    })
  })

  it('spans the panel under the name or over it on a phone', () => {
    const phone = { width: 390, height: 844 }
    const drawer = { left: 0, width: 390 }
    expect(previewPosition(name(300), drawer, phone, card)).toEqual({
      width: 366,
      left: 12,
      top: 326,
    })
    expect(previewPosition(name(500), drawer, phone, card)).toEqual({
      width: 366,
      left: 12,
      bottom: 350,
    })
  })
})
