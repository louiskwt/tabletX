# tabletX

Collaborative whiteboard for live tutoring. A student writes on a worksheet with a stylus. A tutor sees the ink as it is drawn, annotates in their own color, and can follow the student's pan and zoom. The client is a Vite + React PWA. Strokes sync through Yjs.

The product blueprint is [docs/spec.md](docs/spec.md). Storage, permissions, and known limits are in [docs/architecture.md](docs/architecture.md). Test commands and the iPad checklist are in [docs/testing.md](docs/testing.md).

## Run

```sh
npm install
npm run server
npm run dev
```

The sync server listens on port 1234. The app listens on port 5173.

Student:

```text
http://localhost:5173/?session=demo&exercise=1&role=student&name=Ada
```

Tutor:

```text
http://localhost:5173/?session=demo&exercise=1&role=tutor&name=Tutor
```

On an iPad, use the computer's LAN address for both the page and the socket. The client connects to `ws://<the page hostname>:1234`.

Query parameters:

| Param | Meaning |
| --- | --- |
| `session`, `exercise` | Room `session:{session}:exercise:{exercise}`. Letters, digits, `_`, `-`. |
| `role` | `student` or `tutor`. |
| `name` | Shown on the live cursor. |
| `user` | Stable author id. If omitted, one is stored in `localStorage`. |
| `ws` | Override the websocket origin, for example `ws://192.168.1.20:1234`. |
| `token` | Dev token. Defaults to `dev`. Set `TABLETX_TOKEN` on the server to require something else. |
| `pdf` | PDF URL. The first client copies it into the shared session. Import PDF does the same from a local file. |
| `image` | Page image. Defaults to `/worksheet.svg`. |

`npm run server` accepts `PORT` and `TABLETX_TOKEN`.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Vite dev server. |
| `npm run server` | Websocket rooms. |
| `npm run build` | Typecheck and production build, including the service worker. |
| `npm run preview` | Serve the production build. |
| `npm test` | Vitest unit and two-document sync tests. |
| `npm run test:e2e` | Playwright. Two browsers, one room. Needs `npx playwright install chromium` once. |

## Layout

```text
server/           y-websocket room server
src/components/   canvas, toolbar, header
src/hooks/        session, pointers, viewport
src/lib/          pure math, Yjs helpers, renderer
src/types/        stroke and awareness types
e2e/              two-client Playwright tests
```
