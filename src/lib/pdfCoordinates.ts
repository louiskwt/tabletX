import { WORLD_HEIGHT, WORLD_WIDTH } from '../types/canvas.ts'

/** World units per PDF point. Export divides by this and flips Y into PDF space. */
export const PDF_WORLD_SCALE = 2

export interface PageBox {
  width: number
  height: number
}

export function worldSizeForBox(box: PageBox): { width: number; height: number } {
  return {
    width: box.width * PDF_WORLD_SCALE,
    height: box.height * PDF_WORLD_SCALE,
  }
}

export function worldSizeForPage(boxes: PageBox[], page: number): { width: number; height: number } {
  const box = boxes[page - 1]
  if (!box || box.width <= 0 || box.height <= 0) {
    return { width: WORLD_WIDTH, height: WORLD_HEIGHT }
  }
  return worldSizeForBox(box)
}

/** Top-left world origin to PDF user space (origin at the bottom-left, units in points). */
export function worldToPdf(x: number, y: number, box: PageBox): { x: number; y: number } {
  return {
    x: x / PDF_WORLD_SCALE,
    y: box.height - y / PDF_WORLD_SCALE,
  }
}

export function boxesMatch(left: PageBox[], right: PageBox[]): boolean {
  if (left.length !== right.length) return false
  return left.every(
    (box, index) => box.width === right[index]?.width && box.height === right[index]?.height,
  )
}
