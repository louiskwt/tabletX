# Architecture

tabletX is a single Vite app plus a small Node websocket process. Two browsers join one Yjs document. Ink committed on either side ends up in both documents. Ink still in progress never enters that document.

## Layers

```text
pointer events
  -> screenToWorld
  -> active canvas + awareness (once per frame)
  -> on pointerup, one Y.Map pushed into strokes
       -> y-indexeddb
       -> y-websocket
       -> the other client's committed canvas
```

The background canvas paints the desk, then the page. A shared PDF page or `/worksheet.svg` is drawn into the page rectangle. Ruled lines show when no bitmap is ready. The committed canvas redraws only when the stroke list or the viewport changes. The active canvas redraws at most once per frame and only contains in-progress outlines.

Cursor names are HTML so they stay sharp on a retina screen. They follow awareness `cursor` in world space.

## Why strokes are Y.Maps

The product type is still the `Stroke` object in `src/types/canvas.ts`. Inside the document each stroke is a `Y.Map` stored in the `strokes` `Y.Array`.

A plain JSON object in a `Y.Array` cannot flip `isDeleted` in place, and `Y.UndoManager` would not see that field change as its own item. A map can. `commitStroke` inserts the map in a transaction whose origin is `doc.clientID`. `setStrokeDeleted` toggles `isDeleted` with the same origin. The undo manager tracks only that origin, so a remote stroke is never an undo step.

Points are one JSON value on the map. They are immutable after `pointerup`. The live stroke is not in the array: it is `activeStroke` on awareness, replaced at most once per animation frame.

`page` is stored on the stroke. The shared `meta.page` is the page both people are looking at. Either person writes it. Ink from page 1 stays off page 2.

## World space

With no PDF, the page is 1000 by 1414. A loaded PDF page uses that page's width and height in points, times two, so the bitmap fills the page instead of being stretched onto A4. `fitWorksheet` letterboxes the current page with padding and refits when the size changes. Pointers convert with `(screen - offset) / scale` before they are stored, so a 13-inch laptop and an 11-inch iPad place the same mark on the same question.

Tutor follow mode reads a student's `viewport` from awareness and applies it locally. While follow is on, local wheel and pinch gestures are ignored.

## Offline

`IndexeddbPersistence` is attached to the same room name as the socket. Draws while `provider.disconnect()` is in effect (or the network is gone) stay in the local document. `connect()` runs the normal Yjs sync step and the other client receives the missed strokes. The dev server keeps rooms in memory until it exits. After a server restart the clients still have IndexedDB and sync upward.

The service worker precaches the app shell and uses stale-while-revalidate for worksheet images and PDFs. IndexedDB, not the service worker, is what saves the ink.

## Permissions

`src/lib/permissions.ts` decides before a write:

- Both roles may add a stroke. The session hook stamps `userId` and `role` from the signed-in identity, not from the pointer payload.
- A student may tombstone only their own strokes.
- A tutor may tombstone tutor strokes. Student strokes require "Edit student ink".
- Either role may change `meta.page`. Follow mode stays with the tutor.

The websocket server checks the room name and the dev token (`TABLETX_TOKEN`, default `dev`) and then relays Yjs updates as opaque bytes. It does not enforce stroke ownership. A modified client can write another user's strokes. Replacing the dev token with a JWT is the intended next step; rejecting unauthorized updates means decoding Yjs sync messages on the server, which this build does not do.

## Rooms and identity

`session:{sessionId}:exercise:{exerciseId}` with ids limited to letters, digits, `_`, and `-`. The page URL carries `role`, `name`, and optional `user`. A missing user id is created once and kept in `localStorage` so a refresh stays the same author.

Apple Pencil checks (`pointerType === 'pen'`, coalesced events, palm rejection) are implemented in `usePointerInput`. A laptop uses the mouse. Pencil-only mode defaults on when the primary pointer is coarse.

## Worksheet PDF

Either person can import a PDF. The file lives in the `worksheet` Y.Map (`name` and `bytes`) and syncs through the same websocket and IndexedDB path as the ink. A `?pdf=` URL is fetched once by the first client that sees an empty worksheet and written into that map, so the other client does not need the URL.

A new visit to a room that still has marks or a worksheet asks you to export before the page is cleared, unless someone is already in the session. Refreshing the same tab keeps the page. Importing a PDF starts that file blank: when the session already has marks, export them first, then the ink is removed, the page returns to 1, and undo cannot bring the old marks back.

When the PDF loads, `meta.pageCount` and `meta.pageBoxes` record each page's size in PDF points. `meta.page` is clamped if the new file is shorter. Export copies the original pages and paints live strokes as filled vector outlines (`x / 2`, `pageHeight - y / 2`). Highlighter alpha matches the screen. Deleted strokes are skipped, and the original text stays in the file. With no PDF, export is one raster of the ruled sheet plus the ink on page 1. The download is `session-{id}-exercise-{id}.pdf`.

```mermaid
flowchart LR
  file[Local PDF] --> ymap[Y.Map worksheet bytes]
  ymap --> idb[IndexedDB]
  ymap --> peer[Other client]
  peer --> pdfjs[pdf.js page bitmap]
  pdfjs --> canvas[Background canvas]
  ink[Strokes for current page] --> canvas
  ymap --> exportPdf[pdf-lib export]
  ink --> exportPdf
```

## Process model

`npm run server` listens on `0.0.0.0:1234`. `npm run dev` serves the client. The client connects to `ws://{hostname}:1234`, so an iPad that opens the dev machine's LAN address also reaches the sync port on that host.
