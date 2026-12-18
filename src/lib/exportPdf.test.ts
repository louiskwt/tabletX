import { PDFArray, PDFDocument } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import type { Stroke } from '../types/canvas.ts'
import { exportSessionPdf } from './exportPdf.ts'

function contentSize(pdf: PDFDocument, index: number): number {
  const contents = pdf.getPage(index).node.Contents()
  if (!contents) return 0
  const items = contents instanceof PDFArray ? contents.asArray() : [contents]
  return items.reduce((total, item) => {
    const stream = pdf.context.lookup(item)
    if (stream && typeof stream === 'object' && 'getContentsSize' in stream) {
      return total + (stream as { getContentsSize: () => number }).getContentsSize()
    }
    return total
  }, 0)
}

function ink(page: number, deleted = false): Stroke {
  return {
    id: deleted ? 'deleted' : 'stroke',
    userId: 'ada',
    role: 'student',
    tool: 'pen',
    color: '#112233',
    baseSize: 6,
    page,
    createdAt: 1,
    isDeleted: deleted,
    points: [
      { x: 40, y: 40, pressure: 0.5, t: 0 },
      { x: 120, y: 160, pressure: 0.9, t: 20 },
      { x: 180, y: 80, pressure: 0.4, t: 40 },
    ],
  }
}

describe('pdf export', () => {
  it('keeps two pages and paints a stroke only on page 2', async () => {
    const source = await PDFDocument.create()
    source.addPage([200, 300])
    source.addPage([220, 280])
    const original = await source.save()
    const blank = await PDFDocument.load(original)

    const exported = await exportSessionPdf({
      source: new Uint8Array(original),
      strokes: [ink(2), ink(2, true)],
    })
    const out = await PDFDocument.load(exported)

    expect(out.getPageCount()).toBe(2)
    expect(out.getPage(0).getSize()).toEqual({ width: 200, height: 300 })
    expect(out.getPage(1).getSize()).toEqual({ width: 220, height: 280 })
    expect(contentSize(out, 0)).toBe(contentSize(blank, 0))
    expect(contentSize(out, 1)).toBeGreaterThan(contentSize(blank, 1))
  })
})
