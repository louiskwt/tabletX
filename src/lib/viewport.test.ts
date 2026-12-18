import { describe, expect, it } from 'vitest'
import { fitWorksheet, pinchViewport, screenToWorld, worldToScreen, zoomAt } from './viewport.ts'
import { WORLD_HEIGHT, WORLD_WIDTH } from '../types/canvas.ts'

describe('viewport', () => {
  it('round-trips a worksheet point on a laptop and a tablet', () => {
    const world = { x: 250, y: 700 }
    const views = [
      fitWorksheet(1440, 900, WORLD_WIDTH, WORLD_HEIGHT, 32),
      fitWorksheet(1024, 768, WORLD_WIDTH, WORLD_HEIGHT, 16),
    ]
    for (const viewport of views) {
      const screen = worldToScreen(world.x, world.y, viewport)
      const back = screenToWorld(screen.x, screen.y, viewport)
      expect(back.x).toBeCloseTo(world.x)
      expect(back.y).toBeCloseTo(world.y)
      expect(viewport.scale).toBeGreaterThan(0)
      expect(viewport.scale).toBeLessThan(1)
    }
  })

  it('keeps the worksheet point under the cursor when zooming', () => {
    const viewport = fitWorksheet(800, 600, WORLD_WIDTH, WORLD_HEIGHT, 0)
    const before = screenToWorld(400, 300, viewport)
    const next = zoomAt(viewport, 400, 300, 1.5)
    const after = screenToWorld(400, 300, next)
    expect(after.x).toBeCloseTo(before.x)
    expect(after.y).toBeCloseTo(before.y)
    expect(next.scale).toBeCloseTo(viewport.scale * 1.5)
  })

  it('follows a two-finger pinch', () => {
    const viewport = fitWorksheet(800, 600, WORLD_WIDTH, WORLD_HEIGHT, 0)
    const next = pinchViewport(viewport, { x: 200, y: 200, dist: 100 }, { x: 220, y: 210, dist: 140 })
    expect(next.scale).toBeGreaterThan(viewport.scale)
    expect(next.offsetX).not.toBe(viewport.offsetX)
    expect(next.offsetY).not.toBe(viewport.offsetY)
  })
})
