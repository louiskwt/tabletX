import type { PeerPresence } from '../../types/canvas.ts'
import { worldToScreen, type Viewport } from '../../lib/viewport.ts'

export function CursorOverlay({
  peers,
  viewport,
  page,
}: {
  peers: PeerPresence[]
  viewport: Viewport
  page: number
}) {
  return (
    <div className="cursors" aria-hidden="true">
      {peers.map((peer) => {
        const cursor = peer.state.cursor
        const writing = peer.state.activeStroke
        if (!cursor) return null
        if (writing && writing.page !== page) return null
        const screen = worldToScreen(cursor.x, cursor.y, viewport)
        return (
          <div
            key={peer.clientId}
            className="cursor"
            style={{ transform: `translate(${screen.x}px, ${screen.y}px)` }}
          >
            <span className="cursor-dot" style={{ background: peer.state.user.color }} />
            <span className="cursor-name">
              {peer.state.user.name}
              {writing ? ' is writing' : ''}
            </span>
          </div>
        )
      })}
    </div>
  )
}
