import { getStroke } from 'perfect-freehand'
import type { ActiveStroke, StrokePoint } from '../types/canvas.ts'

export function toFreehandInput(points: StrokePoint[]): number[][] {
  return points.map((point) => [point.x, point.y, point.pressure > 0 ? point.pressure : 0.5])
}

export function strokeOutline(stroke: Pick<ActiveStroke, 'tool' | 'baseSize' | 'points'>, complete = true): number[][] {
  if (stroke.points.length === 0 || stroke.tool === 'eraser') return []
  const size = stroke.tool === 'highlighter' ? stroke.baseSize * 3 : stroke.baseSize
  const outline = getStroke(toFreehandInput(stroke.points), {
    size,
    thinning: stroke.tool === 'highlighter' ? 0 : 0.55,
    smoothing: 0.5,
    streamline: 0.5,
    simulatePressure: false,
    last: complete,
    start: stroke.tool === 'highlighter' ? { cap: true } : { cap: true, taper: 8 },
    end: stroke.tool === 'highlighter' ? { cap: true } : { cap: true, taper: 8 },
  })
  return outline.map((point) => [point[0], point[1]])
}

export function outlineToPath(outline: number[][]): Path2D {
  const path = new Path2D()
  if (outline.length === 0) return path
  path.moveTo(outline[0][0], outline[0][1])
  for (let index = 1; index < outline.length; index += 1) {
    path.lineTo(outline[index][0], outline[index][1])
  }
  path.closePath()
  return path
}

export const HIGHLIGHTER_ALPHA = 0.4

export function drawStroke(
  ctx: CanvasRenderingContext2D,
  stroke: Pick<ActiveStroke, 'tool' | 'baseSize' | 'points' | 'color'>,
  complete = true,
) {
  const outline = strokeOutline(stroke, complete)
  if (outline.length < 2) return
  ctx.save()
  ctx.fillStyle = stroke.color
  ctx.globalAlpha = stroke.tool === 'highlighter' ? HIGHLIGHTER_ALPHA : 1
  ctx.fill(outlineToPath(outline))
  ctx.restore()
}

export function highlighterSize(baseSize: number): number {
  return baseSize * 3
}
