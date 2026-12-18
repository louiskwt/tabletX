import { describe, expect, it } from 'vitest'
import type { Stroke } from '../types/canvas.ts'
import { strokeHitsPoint } from './hitTest.ts'
import { highlighterSize, strokeOutline } from './strokeRenderer.ts'

function line(pressure: (index: number) => number): Stroke['points'] {
  return Array.from({ length: 40 }, (_, index) => ({
    x: index * 8,
    y: 0,
    pressure: pressure(index),
    t: index * 16,
  }))
}

function thicknessSamples(outline: number[][], from: number, to: number): number[] {
  const samples: number[] = []
  for (let x = from; x <= to; x += 8) {
    const crossings: number[] = []
    for (let index = 0; index < outline.length; index += 1) {
      const start = outline[index]
      const end = outline[(index + 1) % outline.length]
      const spans = (start[0] <= x && end[0] >= x) || (end[0] <= x && start[0] >= x)
      if (!spans) continue
      const dx = end[0] - start[0]
      const t = dx === 0 ? 0 : (x - start[0]) / dx
      crossings.push(start[1] + t * (end[1] - start[1]))
    }
    if (crossings.length >= 2) samples.push(Math.max(...crossings) - Math.min(...crossings))
  }
  return samples
}

describe('stroke renderer', () => {
  it('returns a polygon for a pressured pen stroke', () => {
    const outline = strokeOutline({
      tool: 'pen',
      baseSize: 8,
      points: line((index) => (index < 20 ? 0.15 : 1)),
    })
    expect(outline.length).toBeGreaterThan(4)
    const samples = thicknessSamples(outline, 40, 280)
    expect(samples.length).toBeGreaterThan(3)
    expect(Math.max(...samples) - Math.min(...samples)).toBeGreaterThan(1)
  })

  it('keeps highlighter width stable', () => {
    const baseSize = 10
    const outline = strokeOutline({
      tool: 'highlighter',
      baseSize,
      points: line(() => 0.5),
    })
    const samples = thicknessSamples(outline, 40, 280)
    const mean = samples.reduce((sum, value) => sum + value, 0) / samples.length
    const deviation = Math.max(...samples.map((value) => Math.abs(value - mean)))
    expect(mean).toBeGreaterThan(highlighterSize(baseSize) * 0.7)
    expect(mean).toBeLessThan(highlighterSize(baseSize) * 1.35)
    expect(deviation).toBeLessThan(mean * 0.2)
  })

  it('hit-tests the stroke spine and misses a distant point', () => {
    const stroke: Stroke = {
      id: 's',
      userId: 'ada',
      role: 'student',
      tool: 'pen',
      color: '#111',
      baseSize: 4,
      page: 1,
      createdAt: 1,
      points: [
        { x: 0, y: 0, pressure: 0.5, t: 0 },
        { x: 100, y: 0, pressure: 0.5, t: 20 },
      ],
    }
    expect(strokeHitsPoint(stroke, 50, 0, 8)).toBe(true)
    expect(strokeHitsPoint(stroke, 50, 40, 8)).toBe(false)
  })
})
