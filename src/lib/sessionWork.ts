import type { Stroke } from '../types/canvas.ts'

export function hasVisibleInk(strokes: Pick<Stroke, 'isDeleted' | 'tool'>[]): boolean {
  return strokes.some((stroke) => !stroke.isDeleted && stroke.tool !== 'eraser')
}
