import { describe, expect, it } from 'vitest'
import { canDrawWithPointer, shouldPanZoom } from './pointerPolicy.ts'

describe('pointer policy', () => {
  it('draws with a pen and a primary mouse button', () => {
    expect(canDrawWithPointer({ pointerType: 'pen', button: 0, pencilOnly: true, penIsDown: false, touchCount: 1 })).toBe(true)
    expect(canDrawWithPointer({ pointerType: 'mouse', button: 0, pencilOnly: false, penIsDown: false, touchCount: 0 })).toBe(true)
    expect(canDrawWithPointer({ pointerType: 'mouse', button: 2, pencilOnly: false, penIsDown: false, touchCount: 0 })).toBe(false)
  })

  it('rejects touch while pencil-only is on or a pen is down', () => {
    expect(canDrawWithPointer({ pointerType: 'touch', button: 0, pencilOnly: true, penIsDown: false, touchCount: 1 })).toBe(false)
    expect(canDrawWithPointer({ pointerType: 'touch', button: 0, pencilOnly: false, penIsDown: true, touchCount: 1 })).toBe(false)
    expect(canDrawWithPointer({ pointerType: 'touch', button: 0, pencilOnly: false, penIsDown: false, touchCount: 1 })).toBe(true)
  })

  it('uses a second finger to pan instead of drawing', () => {
    expect(canDrawWithPointer({ pointerType: 'touch', button: 0, pencilOnly: false, penIsDown: false, touchCount: 2 })).toBe(false)
    expect(shouldPanZoom({ touchCount: 2, penIsDown: false })).toBe(true)
    expect(shouldPanZoom({ touchCount: 2, penIsDown: true })).toBe(false)
    expect(shouldPanZoom({ touchCount: 1, penIsDown: false })).toBe(false)
  })
})
