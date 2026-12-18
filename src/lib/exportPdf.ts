import { PDFDocument, rgb } from 'pdf-lib'
import { paintPaper, paintStrokes } from './canvasSurface.ts'
import { PDF_WORLD_SCALE } from './pdfCoordinates.ts'
import { HIGHLIGHTER_ALPHA, strokeOutline } from './strokeRenderer.ts'
import { WORLD_HEIGHT, WORLD_WIDTH, type Stroke } from '../types/canvas.ts'

export function exportFileName(sessionId: string, exerciseId: string): string {
  return `session-${sessionId}-exercise-${exerciseId}.pdf`
}

function parseHex(color: string): { r: number; g: number; b: number } {
  const match = /^#([0-9a-f]{6})$/i.exec(color.trim())
  if (!match) return { r: 0, g: 0, b: 0 }
  const value = Number.parseInt(match[1], 16)
  return {
    r: ((value >> 16) & 255) / 255,
    g: ((value >> 8) & 255) / 255,
    b: (value & 255) / 255,
  }
}

function outlineToSvg(outline: number[][]): string {
  const commands = outline.map((point, index) => {
    const x = Math.round((point[0] / PDF_WORLD_SCALE) * 100) / 100
    const y = Math.round((point[1] / PDF_WORLD_SCALE) * 100) / 100
    return `${index === 0 ? 'M' : 'L'} ${x} ${y}`
  })
  return `${commands.join(' ')} Z`
}

function drawStrokeOnPage(
  page: ReturnType<PDFDocument['getPage']>,
  stroke: Stroke,
  pageHeight: number,
) {
  const outline = strokeOutline(stroke, true)
  if (outline.length < 2) return
  const { r, g, b } = parseHex(stroke.color)
  page.drawSvgPath(outlineToSvg(outline), {
    x: 0,
    y: pageHeight,
    color: rgb(r, g, b),
    opacity: stroke.tool === 'highlighter' ? HIGHLIGHTER_ALPHA : 1,
  })
}

async function rasterRuledSheet(strokes: Stroke[]): Promise<Uint8Array> {
  const canvas = document.createElement('canvas')
  canvas.width = WORLD_WIDTH
  canvas.height = WORLD_HEIGHT
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not rasterize the worksheet')
  paintPaper(context, WORLD_WIDTH, WORLD_HEIGHT, null)
  paintStrokes(
    context,
    strokes.filter((stroke) => stroke.page === 1),
    true,
  )
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Could not encode the worksheet')
  return new Uint8Array(await blob.arrayBuffer())
}

export async function exportSessionPdf(options: {
  source: Uint8Array | null
  strokes: Stroke[]
}): Promise<Uint8Array> {
  const live = options.strokes.filter((stroke) => !stroke.isDeleted && stroke.tool !== 'eraser')
  if (options.source && options.source.byteLength > 0) {
    const pdf = await PDFDocument.load(options.source)
    for (const [index, page] of pdf.getPages().entries()) {
      const { height } = page.getSize()
      const pageNumber = index + 1
      for (const stroke of live) {
        if (stroke.page !== pageNumber) continue
        drawStrokeOnPage(page, stroke, height)
      }
    }
    return pdf.save()
  }

  const pdf = await PDFDocument.create()
  const page = pdf.addPage([WORLD_WIDTH, WORLD_HEIGHT])
  const png = await pdf.embedPng(await rasterRuledSheet(live))
  page.drawImage(png, { x: 0, y: 0, width: WORLD_WIDTH, height: WORLD_HEIGHT })
  return pdf.save()
}

export function downloadPdf(bytes: Uint8Array, fileName: string) {
  const blob = new Blob([Uint8Array.from(bytes)], { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  URL.revokeObjectURL(url)
}
