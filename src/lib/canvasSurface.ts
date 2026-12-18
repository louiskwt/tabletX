import type { Viewport } from './viewport.ts'
import type { ActiveStroke } from '../types/canvas.ts'
import { drawStroke } from './strokeRenderer.ts'

export function prepareCanvas(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  dpr: number,
): CanvasRenderingContext2D | null {
  const pixelWidth = Math.max(1, Math.round(width * dpr))
  const pixelHeight = Math.max(1, Math.round(height * dpr))
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth
    canvas.height = pixelHeight
  }
  const context = canvas.getContext('2d')
  if (!context) return null
  context.setTransform(dpr, 0, 0, dpr, 0, 0)
  context.clearRect(0, 0, width, height)
  return context
}

export function withWorld(context: CanvasRenderingContext2D, viewport: Viewport, draw: () => void) {
  context.save()
  context.translate(viewport.offsetX, viewport.offsetY)
  context.scale(viewport.scale, viewport.scale)
  try {
    draw()
  } finally {
    context.restore()
  }
}

export function paintDesk(context: CanvasRenderingContext2D, width: number, height: number) {
  context.fillStyle = '#e7e1d6'
  context.fillRect(0, 0, width, height)
}

export function paintPaper(
  context: CanvasRenderingContext2D,
  worldWidth: number,
  worldHeight: number,
  bitmap: CanvasImageSource | null,
) {
  context.fillStyle = '#fbf7ef'
  context.fillRect(0, 0, worldWidth, worldHeight)
  if (bitmap) {
    context.drawImage(bitmap, 0, 0, worldWidth, worldHeight)
    return
  }
  context.save()
  context.strokeStyle = '#eadfce'
  context.lineWidth = 1
  context.beginPath()
  for (let y = 120; y < worldHeight - 40; y += 36) {
    context.moveTo(64, y)
    context.lineTo(worldWidth - 48, y)
  }
  context.stroke()
  context.strokeStyle = '#e7b4b4'
  context.beginPath()
  context.moveTo(88, 72)
  context.lineTo(88, worldHeight - 48)
  context.stroke()
  context.restore()
}

export function paintStrokes(
  context: CanvasRenderingContext2D,
  strokes: Array<Pick<ActiveStroke, 'tool' | 'baseSize' | 'points' | 'color'>>,
  complete: boolean,
) {
  for (const stroke of strokes) drawStroke(context, stroke, complete)
}
