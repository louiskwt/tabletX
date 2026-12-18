import { useCallback, useEffect, useRef, useState } from 'react'
import { fitWorksheet, nearlyEqual, type Viewport } from '../lib/viewport.ts'

export function useViewportTransform(worldWidth: number, worldHeight: number) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [viewport, setViewportState] = useState<Viewport>({ scale: 1, offsetX: 0, offsetY: 0 })
  const viewportRef = useRef(viewport)
  const [size, setSize] = useState({ width: 0, height: 0 })

  const commit = useCallback((next: Viewport) => {
    if (nearlyEqual(viewportRef.current, next)) return
    viewportRef.current = next
    setViewportState(next)
  }, [])

  const setViewport = useCallback(
    (next: Viewport) => {
      commit({ ...next, scale: Math.min(6, Math.max(0.2, next.scale)) })
    },
    [commit],
  )

  useEffect(() => {
    const element = containerRef.current
    if (!element) return
    const fit = () => {
      const rect = element.getBoundingClientRect()
      if (rect.width < 2 || rect.height < 2) return
      setSize({ width: rect.width, height: rect.height })
      commit(fitWorksheet(rect.width, rect.height, worldWidth, worldHeight, 28))
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(element)
    return () => observer.disconnect()
  }, [worldWidth, worldHeight, commit])

  return { containerRef, viewport, viewportRef, setViewport, setViewportExact: commit, size }
}
