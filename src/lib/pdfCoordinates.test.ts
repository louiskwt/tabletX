import { describe, expect, it } from 'vitest'
import { PDF_WORLD_SCALE, worldSizeForPage, worldToPdf } from './pdfCoordinates.ts'
import { WORLD_HEIGHT, WORLD_WIDTH } from '../types/canvas.ts'
import { pdfRejection } from './worksheetFile.ts'

describe('pdf coordinates', () => {
  const box = { width: 200, height: 400 }

  it('maps page corners and the midpoint back onto the PDF', () => {
    expect(worldToPdf(0, 0, box)).toEqual({ x: 0, y: 400 })
    expect(worldToPdf(box.width * PDF_WORLD_SCALE, box.height * PDF_WORLD_SCALE, box)).toEqual({ x: 200, y: 0 })
    expect(worldToPdf(box.width, box.height, box)).toEqual({ x: 100, y: 200 })
  })

  it('sizes the world to the current page, and keeps the ruled sheet otherwise', () => {
    expect(worldSizeForPage([box, { width: 300, height: 100 }], 2)).toEqual({ width: 600, height: 200 })
    expect(worldSizeForPage([], 1)).toEqual({ width: WORLD_WIDTH, height: WORLD_HEIGHT })
  })

  it('rejects a file that is not a PDF or is over 20MB', () => {
    expect(pdfRejection('notes.pdf', Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d]))).toBeNull()
    expect(pdfRejection('notes.txt', Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d]))).toMatch(/PDF/)
    expect(pdfRejection('notes.pdf', Uint8Array.from([1, 2, 3, 4, 5]))).toMatch(/not a PDF/)
    const huge = new Uint8Array(20 * 1024 * 1024 + 1)
    huge.set([0x25, 0x50, 0x44, 0x46, 0x2d])
    expect(pdfRejection('notes.pdf', huge)).toMatch(/20MB/)
  })
})
