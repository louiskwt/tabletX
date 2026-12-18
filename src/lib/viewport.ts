export interface Viewport {
  scale: number
  offsetX: number
  offsetY: number
}

export function fitWorksheet(
  viewWidth: number,
  viewHeight: number,
  worldWidth: number,
  worldHeight: number,
  padding: number,
): Viewport {
  const pad = Math.max(0, Math.min(padding, viewWidth / 4, viewHeight / 4))
  const innerWidth = Math.max(1, viewWidth - pad * 2)
  const innerHeight = Math.max(1, viewHeight - pad * 2)
  const scale = Math.min(innerWidth / worldWidth, innerHeight / worldHeight)
  return {
    scale,
    offsetX: (viewWidth - worldWidth * scale) / 2,
    offsetY: (viewHeight - worldHeight * scale) / 2,
  }
}

export function screenToWorld(x: number, y: number, viewport: Viewport): { x: number; y: number } {
  return {
    x: (x - viewport.offsetX) / viewport.scale,
    y: (y - viewport.offsetY) / viewport.scale,
  }
}

export function worldToScreen(x: number, y: number, viewport: Viewport): { x: number; y: number } {
  return {
    x: x * viewport.scale + viewport.offsetX,
    y: y * viewport.scale + viewport.offsetY,
  }
}

export function clampScale(scale: number): number {
  return Math.min(6, Math.max(0.2, scale))
}

export function zoomAt(viewport: Viewport, screenX: number, screenY: number, factor: number): Viewport {
  const nextScale = clampScale(viewport.scale * factor)
  const world = screenToWorld(screenX, screenY, viewport)
  return {
    scale: nextScale,
    offsetX: screenX - world.x * nextScale,
    offsetY: screenY - world.y * nextScale,
  }
}

export function pinchViewport(
  viewport: Viewport,
  previous: { x: number; y: number; dist: number },
  next: { x: number; y: number; dist: number },
): Viewport {
  if (previous.dist < 1 || next.dist < 1) return viewport
  const zoomed = zoomAt(viewport, previous.x, previous.y, next.dist / previous.dist)
  return {
    scale: zoomed.scale,
    offsetX: zoomed.offsetX + (next.x - previous.x),
    offsetY: zoomed.offsetY + (next.y - previous.y),
  }
}

export function nearlyEqual(a: Viewport, b: Viewport): boolean {
  return (
    Math.abs(a.scale - b.scale) < 0.0001 &&
    Math.abs(a.offsetX - b.offsetX) < 0.1 &&
    Math.abs(a.offsetY - b.offsetY) < 0.1
  )
}
