# Testing

Automated tests cover coordinate math, permissions, stroke outlines, the Yjs merge, and a two-browser sync. A physical iPad is still required for Apple Pencil pressure, palm rejection, and ProMotion. CI cannot see those.

## Unit tests

```sh
npm test
```

Vitest runs in Node:

- `screenToWorld` / `worldToScreen` round-trip on a wide laptop viewport and a tablet viewport. Zoom keeps the worksheet point under the cursor.
- Student and tutor erase rules, including "Edit student ink". Both roles may change the page.
- A page corner and its midpoint map back onto PDF points. A session with no PDF stays 1000 by 1414.
- Worksheet bytes sync to a second document and are not an undo step. A shorter PDF clamps `meta.page`.
- `pdf-lib` export of a two-page file stays two pages, and a stroke on page 2 grows only that page.
- Two `Y.Doc`s linked by updates: a committed stroke arrives, a tombstone arrives, and undo removes only the local stroke.
- `perfect-freehand` returns a polygon for a pressured pen stroke. A highlighter stroke stays near a constant width.
- Pointer policy: pencil-only ignores touch, a second touch pans, a pen rejects a palm.

## End to end

Install the browser once:

```sh
npx playwright install chromium
```

Then, with ports 5173 and 1234 free:

```sh
npm run test:e2e
```

Playwright starts the websocket server and Vite, then opens two isolated browser contexts (no shared `BroadcastChannel`) on one room.

- Student draws. The tutor's visible stroke count becomes 1.
- Student disconnects through `window.__tabletx.disconnect()`, draws, reconnects. The tutor receives the stroke only after reconnect.
- Student can erase their own stroke. Student cannot erase a tutor stroke. Tutor can erase a tutor stroke.
- Student imports a two-page PDF, draws on page 2, and the tutor sees that stroke only on page 2. Export downloads a two-page PDF.
- Marks already on the page must be exported or discarded before an import. After that, both clients show the new PDF with no old ink.

The disconnect hook closes this tab's socket. It is the in-browser stand-in for dropping the network. Airplane mode on a device is the manual version below.

## Manual iPad pass

Use a physical iPad, Apple Pencil, and the dev machine on the same Wi-Fi.

1. `npm run server`
2. `npm run dev`
3. On the iPad, open `http://<lan-ip>:5173/?session=demo&exercise=1&role=student&name=Ada`
4. On the laptop, open the same URL with `role=tutor&name=Tutor`

Check:

- Pencil strokes track the tip with no obvious lag. Pressure changes the pen width. A fast curve stays smooth (coalesced samples).
- A resting palm does not draw. With "Pencil only" on (the default on a touch device), one finger does not draw. Two fingers pan and zoom.
- Highlighter is wide and translucent. Eraser removes the student's own ink and does not remove the tutor's ink unless the tutor enables "Edit student ink".
- Undo on the iPad removes the student's last stroke and leaves the tutor's marks.
- Tutor follow mode matches the student's pan and zoom.
- Turn on airplane mode, draw several strokes, turn the network back on. The tutor receives every stroke. Nothing already on the page disappears.
- Safari Share → Add to Home Screen. Launch the icon. The browser chrome is gone (`standalone`). Draw once online and confirm the tutor still sees it.
- Optional: `npm run build && npm run preview`, then repeat the load with Wi-Fi off after one successful online visit. The app shell should open from the service worker. Ink still depends on IndexedDB and syncs when the socket returns.

Worksheet PDFs: use Import PDF, or add `&pdf=` with a URL the iPad can fetch. The file is stored in the session, so the other device does not need the same URL. Importing starts the PDF blank. If the page already has marks, export them when asked, then both devices show the new file without the old ink. Page controls on either device move both clients. Ink stays on the page where it was drawn. Export PDF downloads the original pages with that ink on top. A loading indicator shows while a PDF is read and while an export is encoded.
