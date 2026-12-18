# Technical Specification: Collaborative Live-Tutoring Whiteboard PWA

A Progressive Web App for tablets (optimized for iPad and Apple Pencil) where a student completes a handwritten exercise and a tutor watches, annotates, and guides them in real time. Ink should feel like paper: sub-100ms collaboration, local persistence when the network drops, and no app-store install.

Implementation notes that differ from this blueprint live in [architecture.md](architecture.md).

## 1. Goals

- **Low-latency inking.** Pressure, palm rejection, and no perceptible lag.
- **Real-time collaboration.** Bidirectional stroke sync plus live cursors between student and tutor.
- **Offline-first.** Local persistence so intermittent Wi-Fi does not drop work.
- **Zero install.** Add to the iPad Home Screen with the Web App Manifest.

## 2. Stack

| Layer | Technology | Why |
| --- | --- | --- |
| Build and PWA | Vite + `vite-plugin-pwa` | Fast refresh and a Workbox service worker. |
| UI | React 19 + TypeScript | Typed stroke and pointer payloads. |
| Rendering | HTML5 Canvas, three layers | Hundreds of strokes without DOM bloat. |
| Smoothing | `perfect-freehand` | Pressure arrays become variable-width outlines. |
| Sync | Yjs | Conflict-free merges. |
| Local store | `y-indexeddb` | Automatic local document persistence. |
| Transport | `y-websocket` | Room multiplexing, heartbeats, and awareness. |

## 3. Data model

Committed strokes are immutable records. Live ink, before the pen lifts, travels on Yjs Awareness so the tutor sees the stroke form without writing every sample into the permanent history.

```ts
export type ToolType = 'pen' | 'highlighter' | 'eraser'
export type Role = 'student' | 'tutor'

export interface StrokePoint {
  x: number
  y: number
  pressure: number // 0..1 from PointerEvent.pressure
  t: number // ms since stroke start
}

export interface Stroke {
  id: string
  userId: string
  role: Role
  tool: ToolType
  color: string
  baseSize: number
  points: StrokePoint[]
  createdAt: number
  page: number
  isDeleted?: boolean
}

export interface WorksheetBackground {
  pdfUrl?: string
  imageUrl?: string
  width: number
  height: number
}
```

Document shape:

```ts
const yMeta = doc.getMap('meta') // title, page, page count, worksheet size
const yStrokes = doc.getArray('strokes') // committed strokes
const awareness = provider.awareness // cursors and in-progress strokes
```

Awareness, published at most once per animation frame:

```ts
export interface UserAwarenessState {
  user: { id: string; name: string; role: Role; color: string }
  cursor: { x: number; y: number } | null
  activeStroke: Omit<Stroke, 'id' | 'createdAt'> | null
  viewport?: { scale: number; offsetX: number; offsetY: number }
}
```

`page` on a stroke and `viewport` on awareness are part of the shipped model so multi-page worksheets and tutor follow mode have a place to live. See the architecture note for how strokes are stored inside the array.

## 4. Canvas and Apple Pencil

Never redraw the full history on every pointer move. Three stacked canvases, `position: absolute; inset: 0`:

1. **Background.** Worksheet image, PDF page, or ruled paper. Redraws on zoom, pan, or page change.
2. **Committed ink.** Finalized strokes from `yStrokes`. Redraws when that array changes.
3. **Active ink.** Clears and redraws on `requestAnimationFrame` while anyone is drawing. Local stroke, remote `activeStroke`s. Cursor badges are DOM, not canvas pixels.

Pointer input:

- `pointerdown`, `pointermove`, `pointerup`, `pointercancel`.
- Pencil-only mode ignores `touch` for drawing and uses two-finger touch to pan and zoom. A pen that is already down also rejects touch, so a palm does not draw.
- `getCoalescedEvents()` on `pointermove` for samples the display frame skipped.
- Container CSS: `touch-action: none`, `user-select: none`, and the WebKit callout reset. `preventDefault()` on `touchstart` and `gesturestart` to block the Safari magnifier, pull-to-refresh, and swipe-back.
- Backing store is CSS size times `devicePixelRatio`, then `ctx.scale(dpr, dpr)`.

## 5. Coordinates

Stroke coordinates live in worksheet space, default `1000 × 1414` (A4-ish), not in screen pixels.

```
x_world = (x_screen - offsetX) / scale
```

Each client fits that page to its own viewport. Tutor follow mode copies the student's `scale`, `offsetX`, and `offsetY` from awareness.

## 6. PWA and offline

- `display: "standalone"`
- `orientation: "any"`
- App shell (JS, CSS, HTML): precached, CacheFirst.
- Worksheet images and PDFs: StaleWhileRevalidate.
- `y-indexeddb` keeps the Y.Doc. On reconnect, `y-websocket` merges local strokes with the server. No manual replay.

## 7. Roles

Room name: `session:{sessionId}:exercise:{exerciseId}`.

The local server expects a dev token on the socket query string (`token`, default `dev`). This is the seam a short-lived JWT would replace. Role rules run in the client before a write. The server does not decode Yjs updates; that limitation is documented in the architecture note.

- **Student.** Add strokes as themselves. Erase and undo only their own strokes.
- **Tutor.** Add strokes (default red). Erase tutor strokes. With "Edit student ink", also erase student strokes. Change the shared page. Optionally follow the student's viewport.

Undo uses `Y.UndoManager` tracked to the local client id, so it never rewinds the other person's ink.

## 8. Layout

```text
src/
├── components/Canvas/     CollaborativeCanvas, Toolbar, CursorOverlay
├── components/Layout/     SessionHeader
├── hooks/                 useYjsSession, usePointerInput, useViewportTransform
├── lib/                   renderer, schema, viewport, permissions
├── types/canvas.ts
└── App.tsx
server/index.ts            y-websocket compatible room server
```

Open two clients with the same session and different roles:

```text
http://localhost:5173/?session=demo&exercise=1&role=student&name=Ada
http://localhost:5173/?session=demo&exercise=1&role=tutor&name=Tutor
```

## 9. Roadmap this tree implements

1. Local inking: three layers, coalesced points, palm rejection, `perfect-freehand`.
2. Yjs: committed strokes, awareness for live ink, local websocket server, IndexedDB.
3. World-space fit, worksheet image and PDF, undo scoped to the local user, roles, follow mode.
4. PWA manifest, service worker, and disconnect/reconnect coverage in tests plus a manual iPad checklist.
