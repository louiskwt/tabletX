import type { Stroke } from '../types/canvas.ts'

export function distanceToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax
  const dy = by - ay
  const lengthSquared = dx * dx + dy * dy
  if (lengthSquared === 0) return Math.hypot(px - ax, py - ay)
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

export function strokeHitsPoint(stroke: Stroke, x: number, y: number, radius: number): boolean {
  const threshold = radius + stroke.baseSize / 2
  const points = stroke.points
  if (points.length === 0) return false
  if (points.length === 1) {
    return Math.hypot(points[0].x - x, points[0].y - y) <= threshold
  }
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1]
    const current = points[index]
    if (distanceToSegment(x, y, previous.x, previous.y, current.x, current.y) <= threshold) {
      return true
    }
  }
  return false
}
