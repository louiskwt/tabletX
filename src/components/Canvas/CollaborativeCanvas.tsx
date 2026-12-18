import { useEffect, useMemo, useRef, useState } from 'react'
import type { ActiveStroke, Role, ToolType } from '../../types/canvas.ts'
import type { YjsSession } from '../../hooks/useYjsSession.ts'
import { usePointerInput } from '../../hooks/usePointerInput.ts'
import { useViewportTransform } from '../../hooks/useViewportTransform.ts'
import { useWorksheetBitmap } from '../../hooks/useWorksheetBitmap.ts'
import { paintDesk, paintPaper, paintStrokes, prepareCanvas, withWorld } from '../../lib/canvasSurface.ts'
import { strokeHitsPoint } from '../../lib/hitTest.ts'
import { canEraseStroke } from '../../lib/permissions.ts'
import { nearlyEqual } from '../../lib/viewport.ts'
import { CursorOverlay } from './CursorOverlay.tsx'

export function CollaborativeCanvas({
  session,
  tool,
  color,
  baseSize,
  pencilOnly,
  follow,
  allowEditStudentInk,
  role,
  userId,
  imageUrl,
  preparingPdf,
  exporting,
}: {
  session: YjsSession
  tool: ToolType
  color: string
  baseSize: number
  pencilOnly: boolean
  follow: boolean
  allowEditStudentInk: boolean
  role: Role
  userId: string
  imageUrl?: string
  preparingPdf: boolean
  exporting: boolean
}) {
  const worldWidth = session.width
  const worldHeight = session.height
  const { setLocalAwareness, setPageLayout, peers, strokes, page, worksheetBytes } = session
  const { containerRef, viewport, viewportRef, setViewport, setViewportExact, size } =
    useViewportTransform(worldWidth, worldHeight)
  const { bitmap, error, loading } = useWorksheetBitmap({ bytes: worksheetBytes, imageUrl }, page, setPageLayout)
  const busyLabel = exporting ? 'Exporting PDF' : preparingPdf || loading ? 'Loading PDF' : null
  const backgroundRef = useRef<HTMLCanvasElement>(null)
  const committedRef = useRef<HTMLCanvasElement>(null)
  const activeRef = useRef<HTMLCanvasElement>(null)
  const localStrokeRef = useRef<ActiveStroke | null>(null)
  const pendingIdRef = useRef<string | null>(null)
  const sessionRef = useRef(session)
  const allowRef = useRef(allowEditStudentInk)
  const drawActiveRef = useRef<() => void>(() => {})
  const frameRef = useRef(0)
  const dpr = useDevicePixelRatio()

  useEffect(() => {
    sessionRef.current = session
    allowRef.current = allowEditStudentInk
  }, [session, allowEditStudentInk])

  const visible = useMemo(
    () => strokes.filter((stroke) => !stroke.isDeleted && stroke.page === page && stroke.tool !== 'eraser'),
    [strokes, page],
  )

  const requestDraw = () => {
    if (frameRef.current) return
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = 0
      drawActiveRef.current()
    })
  }

  useEffect(() => {
    const { width, height } = size
    drawActiveRef.current = () => {
      const canvas = activeRef.current
      if (!canvas || width === 0) return
      const context = prepareCanvas(canvas, width, height, dpr)
      if (!context) return
      const local = localStrokeRef.current
      const remotes = sessionRef.current.peers.flatMap((peer) => {
        const stroke = peer.state.activeStroke
        if (!stroke || stroke.page !== sessionRef.current.page || stroke.tool === 'eraser') return []
        return [stroke]
      })
      withWorld(context, viewportRef.current, () => {
        if (local && local.tool !== 'eraser') paintStrokes(context, [local], false)
        if (remotes.length > 0) paintStrokes(context, remotes, false)
      })
    }
  }, [dpr, size, viewportRef])

  usePointerInput(containerRef, {
    pencilOnly,
    tool,
    color,
    baseSize,
    role,
    userId,
    page,
    gesturesEnabled: !follow,
    getViewport: () => viewportRef.current,
    onActive: (stroke) => {
      localStrokeRef.current = stroke
      const last = stroke?.points[stroke.points.length - 1]
      sessionRef.current.setLocalAwareness({
        activeStroke: stroke,
        cursor: last ? { x: last.x, y: last.y } : null,
      })
      requestDraw()
    },
    onCommit: (stroke) => {
      const id = crypto.randomUUID()
      pendingIdRef.current = id
      localStrokeRef.current = stroke
      const current = sessionRef.current
      current.setLocalAwareness({ activeStroke: null })
      current.commitStroke({
        ...stroke,
        id,
        createdAt: Date.now(),
      })
      requestDraw()
    },
    onErase: (point, radius) => {
      const current = sessionRef.current
      for (const stroke of current.strokes) {
        if (stroke.isDeleted || stroke.page !== current.page || stroke.tool === 'eraser') continue
        if (!canEraseStroke({ userId, role, allowEditStudentInk: allowRef.current }, stroke)) continue
        if (strokeHitsPoint(stroke, point.x, point.y, radius)) current.eraseStroke(stroke.id, allowRef.current)
      }
    },
    onCursor: (cursor) => {
      sessionRef.current.setLocalAwareness({ cursor })
    },
    onGesture: (next) => {
      if (follow) return
      setViewport(next)
    },
  })

  useEffect(() => {
    setLocalAwareness({ viewport })
  }, [setLocalAwareness, viewport])

  useEffect(() => {
    if (!follow || role !== 'tutor') return
    const student = peers.find((peer) => peer.state.user.role === 'student' && peer.state.viewport)
    const next = student?.state.viewport
    if (!next || nearlyEqual(viewportRef.current, next)) return
    setViewportExact(next)
  }, [follow, role, peers, setViewportExact, viewportRef, size])

  useEffect(() => {
    const canvas = backgroundRef.current
    if (!canvas || size.width === 0) return
    const context = prepareCanvas(canvas, size.width, size.height, dpr)
    if (!context) return
    paintDesk(context, size.width, size.height)
    withWorld(context, viewport, () => {
      paintPaper(context, worldWidth, worldHeight, bitmap)
    })
  }, [bitmap, dpr, size, viewport, worldWidth, worldHeight])

  useEffect(() => {
    const canvas = committedRef.current
    if (!canvas || size.width === 0) return
    const context = prepareCanvas(canvas, size.width, size.height, dpr)
    if (!context) return
    withWorld(context, viewport, () => {
      paintStrokes(context, visible, true)
    })
  }, [visible, dpr, size, viewport])

  useEffect(() => {
    if (pendingIdRef.current && strokes.some((stroke) => stroke.id === pendingIdRef.current)) {
      pendingIdRef.current = null
      localStrokeRef.current = null
    }
    drawActiveRef.current()
  }, [peers, strokes, viewport, size, dpr])

  useEffect(() => {
    return () => {
      if (frameRef.current) window.cancelAnimationFrame(frameRef.current)
    }
  }, [])

  return (
    <div
      ref={containerRef}
      className="stage"
      data-testid="canvas-stage"
      data-ready={size.width > 0 ? 'true' : 'false'}
    >
      <canvas ref={backgroundRef} className="layer" />
      <canvas ref={committedRef} className="layer" />
      <canvas ref={activeRef} className="layer" />
      <CursorOverlay peers={peers} viewport={viewport} page={page} />
      {busyLabel ? (
        <p className="stage-busy" role="status" data-testid={exporting ? 'export-loading' : 'pdf-loading'}>
          <span className="spinner" aria-hidden="true" />
          {busyLabel}
        </p>
      ) : null}
      {error ? <p className="stage-error">{error}</p> : null}
    </div>
  )
}

function useDevicePixelRatio() {
  const [dpr, setDpr] = useState(() => window.devicePixelRatio || 1)
  useEffect(() => {
    const update = () => setDpr(window.devicePixelRatio || 1)
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])
  return dpr
}
