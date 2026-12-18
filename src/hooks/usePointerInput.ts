import { useEffect, useRef, type RefObject } from 'react'
import type { ActiveStroke, StrokePoint, ToolType, Role } from '../types/canvas.ts'
import { canDrawWithPointer, shouldPanZoom } from '../lib/pointerPolicy.ts'
import { pinchViewport, screenToWorld, zoomAt, type Viewport } from '../lib/viewport.ts'

export interface PointerInputOptions {
  pencilOnly: boolean
  tool: ToolType
  color: string
  baseSize: number
  role: Role
  userId: string
  page: number
  gesturesEnabled: boolean
  getViewport: () => Viewport
  onActive: (stroke: ActiveStroke | null) => void
  onCommit: (stroke: ActiveStroke) => void
  onErase: (point: { x: number; y: number }, radius: number) => void
  onCursor: (point: { x: number; y: number } | null) => void
  onGesture: (viewport: Viewport) => void
}

interface TrackedPointer {
  id: number
  x: number
  y: number
  type: string
}

export function usePointerInput(elementRef: RefObject<HTMLElement | null>, options: PointerInputOptions) {
  const optionsRef = useRef(options)

  useEffect(() => {
    optionsRef.current = options
  }, [options])

  useEffect(() => {
    const element = elementRef.current
    if (!element) return

    const pointers = new Map<number, TrackedPointer>()
    let drawingId: number | null = null
    let strokePoints: StrokePoint[] = []
    let strokeStartedAt = 0
    let gesture: { x: number; y: number; dist: number } | null = null

    const touchCount = () => {
      let count = 0
      for (const pointer of pointers.values()) {
        if (pointer.type === 'touch') count += 1
      }
      return count
    }

    const penIsDown = () => {
      for (const pointer of pointers.values()) {
        if (pointer.type === 'pen') return true
      }
      return false
    }

    const localPoint = (clientX: number, clientY: number) => {
      const rect = element.getBoundingClientRect()
      return { x: clientX - rect.left, y: clientY - rect.top }
    }

    const samplesFrom = (event: PointerEvent): StrokePoint[] => {
      const current = optionsRef.current
      const viewport = current.getViewport()
      const coalesced = typeof event.getCoalescedEvents === 'function' ? event.getCoalescedEvents() : []
      const events = coalesced.length > 0 ? coalesced : [event]
      return events.map((sample) => {
        const screen = localPoint(sample.clientX, sample.clientY)
        const world = screenToWorld(screen.x, screen.y, viewport)
        return {
          x: world.x,
          y: world.y,
          pressure: sample.pressure > 0 ? sample.pressure : 0.5,
          t: Math.max(0, sample.timeStamp - strokeStartedAt),
        }
      })
    }

    const appendPoints = (points: StrokePoint[]) => {
      for (const point of points) {
        const last = strokePoints[strokePoints.length - 1]
        if (last && last.x === point.x && last.y === point.y && last.pressure === point.pressure) continue
        strokePoints.push(point)
      }
    }

    const currentStroke = (): ActiveStroke => {
      const current = optionsRef.current
      return {
        userId: current.userId,
        role: current.role,
        tool: current.tool,
        color: current.color,
        baseSize: current.baseSize,
        page: current.page,
        points: strokePoints.slice(),
      }
    }

    const gestureSample = () => {
      const touches = [...pointers.values()].filter((pointer) => pointer.type === 'touch')
      if (touches.length < 2) return null
      const first = localPoint(touches[0].x, touches[0].y)
      const second = localPoint(touches[1].x, touches[1].y)
      return {
        x: (first.x + second.x) / 2,
        y: (first.y + second.y) / 2,
        dist: Math.hypot(first.x - second.x, first.y - second.y),
      }
    }

    const eraseSamples = (event: PointerEvent) => {
      const current = optionsRef.current
      const radius = 16 / current.getViewport().scale
      for (const point of samplesFrom(event)) current.onErase(point, radius)
    }

    const onPointerDown = (event: PointerEvent) => {
      pointers.set(event.pointerId, {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        type: event.pointerType,
      })
      const current = optionsRef.current
      if (shouldPanZoom({ touchCount: touchCount(), penIsDown: penIsDown() })) {
        if (drawingId !== null) {
          drawingId = null
          strokePoints = []
          current.onActive(null)
        }
        gesture = gestureSample()
        return
      }
      if (
        !canDrawWithPointer({
          pointerType: event.pointerType,
          button: event.button,
          pencilOnly: current.pencilOnly,
          penIsDown: penIsDown() && event.pointerType !== 'pen',
          touchCount: touchCount(),
        })
      ) {
        return
      }
      drawingId = event.pointerId
      element.setPointerCapture(event.pointerId)
      if (current.tool === 'eraser') {
        eraseSamples(event)
        return
      }
      strokeStartedAt = event.timeStamp
      strokePoints = []
      appendPoints(samplesFrom(event))
      const stroke = currentStroke()
      current.onActive(stroke)
      const last = stroke.points[stroke.points.length - 1]
      current.onCursor(last ? { x: last.x, y: last.y } : null)
    }

    const onPointerMove = (event: PointerEvent) => {
      const tracked = pointers.get(event.pointerId)
      if (tracked) {
        tracked.x = event.clientX
        tracked.y = event.clientY
      }
      const current = optionsRef.current
      if (gesture && shouldPanZoom({ touchCount: touchCount(), penIsDown: penIsDown() })) {
        const next = gestureSample()
        if (next && current.gesturesEnabled) {
          current.onGesture(pinchViewport(current.getViewport(), gesture, next))
          gesture = next
        }
        return
      }
      if (drawingId === event.pointerId) {
        if (current.tool === 'eraser') {
          eraseSamples(event)
          const screen = localPoint(event.clientX, event.clientY)
          current.onCursor(screenToWorld(screen.x, screen.y, current.getViewport()))
          return
        }
        appendPoints(samplesFrom(event))
        const stroke = currentStroke()
        current.onActive(stroke)
        const last = stroke.points[stroke.points.length - 1]
        current.onCursor(last ? { x: last.x, y: last.y } : null)
        return
      }
      if (event.pointerType === 'touch' && current.pencilOnly) return
      const screen = localPoint(event.clientX, event.clientY)
      current.onCursor(screenToWorld(screen.x, screen.y, current.getViewport()))
    }

    const endPointer = (event: PointerEvent, commit: boolean) => {
      const wasDrawing = drawingId === event.pointerId
      pointers.delete(event.pointerId)
      const current = optionsRef.current
      if (wasDrawing) {
        drawingId = null
        if (current.tool === 'eraser' || !commit) {
          strokePoints = []
          current.onActive(null)
        } else {
          appendPoints(samplesFrom(event))
          const stroke = currentStroke()
          strokePoints = []
          current.onActive(null)
          if (stroke.points.length > 0) current.onCommit(stroke)
        }
      }
      if (!shouldPanZoom({ touchCount: touchCount(), penIsDown: penIsDown() })) gesture = null
      if (pointers.size === 0) current.onCursor(null)
    }

    const onPointerUp = (event: PointerEvent) => endPointer(event, true)
    const onPointerCancel = (event: PointerEvent) => endPointer(event, false)

    const onWheel = (event: WheelEvent) => {
      const current = optionsRef.current
      if (!current.gesturesEnabled) return
      event.preventDefault()
      const screen = localPoint(event.clientX, event.clientY)
      const viewport = current.getViewport()
      if (event.ctrlKey || event.metaKey) {
        current.onGesture(zoomAt(viewport, screen.x, screen.y, Math.exp(-event.deltaY * 0.01)))
        return
      }
      current.onGesture({
        scale: viewport.scale,
        offsetX: viewport.offsetX - event.deltaX,
        offsetY: viewport.offsetY - event.deltaY,
      })
    }

    const blockBrowserGesture = (event: Event) => {
      event.preventDefault()
    }

    element.addEventListener('pointerdown', onPointerDown)
    element.addEventListener('pointermove', onPointerMove)
    element.addEventListener('pointerup', onPointerUp)
    element.addEventListener('pointercancel', onPointerCancel)
    element.addEventListener('wheel', onWheel, { passive: false })
    element.addEventListener('touchstart', blockBrowserGesture, { passive: false })
    element.addEventListener('gesturestart', blockBrowserGesture)

    return () => {
      element.removeEventListener('pointerdown', onPointerDown)
      element.removeEventListener('pointermove', onPointerMove)
      element.removeEventListener('pointerup', onPointerUp)
      element.removeEventListener('pointercancel', onPointerCancel)
      element.removeEventListener('wheel', onWheel)
      element.removeEventListener('touchstart', blockBrowserGesture)
      element.removeEventListener('gesturestart', blockBrowserGesture)
    }
  }, [elementRef])
}
