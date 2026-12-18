import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { Duplex } from 'node:stream'
import { WebSocket, WebSocketServer, type RawData } from 'ws'
import * as Y from 'yjs'
import { authConfigFromEnv, bearer, MAX_UPLOAD_BYTES, mintAllowed, originAllowed, resolveClaims } from './auth.ts'
import { createSnapshotScheduler, MAX_FRAME_BYTES, RoomEngine } from './engine.ts'
import { grantMatches, signGrant, signRoomToken, type RoomClaims } from './jwt.ts'
import { isRoomName, roomName, sessionIds } from './room.ts'
import { insertPostgresEvent, upsertPostgresCheckpoint } from './postgresCheckpoint.ts'
import type { Checkpoint } from './checkpoint.ts'
import { LocalStore } from './stores.ts'

const port = Number(process.env.PORT ?? 1234)
const host = process.env.HOST ?? '0.0.0.0'
const authConfig = authConfigFromEnv(process.env)
const store = new LocalStore(process.env.TABLETX_DATA_DIR ?? 'data', authConfig.jwtSecret)
const databaseUrl = process.env.DATABASE_URL ?? ''
const HIGH_WATER = 512 * 1024
const IDLE_MS = 30_000

interface LiveRoom {
  id: string
  engine: RoomEngine
  conns: Map<WebSocket, string>
  scheduler: ReturnType<typeof createSnapshotScheduler>
  idle: ReturnType<typeof setTimeout> | null
}

const rooms = new Map<string, LiveRoom>()

function toBytes(data: RawData): Uint8Array {
  if (Array.isArray(data)) return new Uint8Array(Buffer.concat(data))
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  return new Uint8Array(data)
}

function messageKind(message: Uint8Array): 'sync' | 'awareness' {
  return message[0] === 1 ? 'awareness' : 'sync'
}

function send(conn: WebSocket, message: Uint8Array) {
  if (conn.readyState !== WebSocket.OPEN && conn.readyState !== WebSocket.CONNECTING) return
  if (conn.bufferedAmount > HIGH_WATER && messageKind(message) === 'awareness') return
  conn.send(message, (error) => {
    if (error) conn.close()
  })
}

async function persistRoom(room: LiveRoom): Promise<Checkpoint> {
  const bytes = Y.encodeStateAsUpdate(room.engine.doc)
  const row = await store.writeSnapshot(room.id, bytes)
  if (databaseUrl) {
    await upsertPostgresCheckpoint(databaseUrl, row).catch((error: unknown) => {
      console.error(`checkpoint ${room.id}`, error)
    })
  }
  return row
}

async function ensureRoom(roomId: string): Promise<LiveRoom> {
  const existing = rooms.get(roomId)
  if (existing) return existing
  const engine = new RoomEngine()
  const snapshot = await store.readSnapshot(roomId)
  if (snapshot) Y.applyUpdate(engine.doc, snapshot)
  const room: LiveRoom = {
    id: roomId,
    engine,
    conns: new Map(),
    scheduler: createSnapshotScheduler({
      flush: async () => {
        await persistRoom(room)
      },
    }),
    idle: null,
  }
  engine.onBroadcast((message, except) => {
    for (const [conn, peerId] of room.conns) {
      if (peerId === except) continue
      const behind = conn.bufferedAmount > HIGH_WATER
      if (behind && messageKind(message) === 'awareness') {
        send(conn, engine.syncStep1())
        continue
      }
      send(conn, message)
    }
  })
  engine.doc.on('update', () => {
    room.scheduler.schedule()
  })
  rooms.set(roomId, room)
  return room
}

function scheduleIdle(room: LiveRoom) {
  if (room.idle) clearTimeout(room.idle)
  room.idle = setTimeout(() => {
    if (room.conns.size > 0) return
    void room.scheduler.flush().then(() => {
      if (room.conns.size === 0) rooms.delete(room.id)
    })
  }, IDLE_MS)
}

function cors(response: ServerResponse) {
  response.setHeader('access-control-allow-origin', '*')
  response.setHeader('access-control-allow-headers', 'authorization, content-type, x-worksheet-name')
  response.setHeader('access-control-allow-methods', 'GET, POST, PUT, OPTIONS')
}

function sendJson(response: ServerResponse, status: number, body: unknown) {
  cors(response)
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(JSON.stringify(body))
}

async function readBody(request: IncomingMessage): Promise<Uint8Array> {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(chunk as Buffer)
  return new Uint8Array(Buffer.concat(chunks))
}

function roomFromPath(pathname: string): { sessionId: string; roomId: string } | null {
  const match = /^\/v1\/sessions\/([^/]+)/.exec(pathname)
  if (!match?.[1]) return null
  const sessionId = decodeURIComponent(match[1])
  return { sessionId, roomId: '' }
}

async function authorizeRequest(request: IncomingMessage, roomId: string): Promise<RoomClaims | null> {
  const url = new URL(request.url ?? '/', 'http://localhost')
  const token = bearer(request.headers.authorization ?? null) || url.searchParams.get('token') || ''
  return resolveClaims(authConfig, token, roomId, {
    userId: url.searchParams.get('user'),
    role: url.searchParams.get('role'),
    name: url.searchParams.get('name'),
  })
}

function canMint(request: IncomingMessage): boolean {
  return mintAllowed(authConfig, bearer(request.headers.authorization ?? null))
}

function requestOrigin(request: IncomingMessage): string | null {
  const origin = request.headers.origin
  return typeof origin === 'string' ? origin : null
}

async function signedAssetUrl(request: IncomingMessage, roomId: string, key: string) {
  const ids = sessionIds(roomId)
  const exp = Math.floor(Date.now() / 1000) + 60 * 60
  const sig = await signGrant(authConfig.jwtSecret, `GET\n${key}\n${exp}`)
  const current = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`)
  const url = new URL(`/v1/sessions/${encodeURIComponent(ids?.sessionId ?? '')}/assets`, current.origin)
  url.searchParams.set('exercise', ids?.exerciseId ?? '1')
  url.searchParams.set('key', key)
  url.searchParams.set('exp', String(exp))
  url.searchParams.set('sig', sig)
  return { url: url.toString(), exp }
}

async function handleHttp(request: IncomingMessage, response: ServerResponse) {
  if (!originAllowed(requestOrigin(request), process.env.TABLETX_ORIGIN)) {
    sendJson(response, 403, { error: 'Forbidden' })
    return
  }
  const url = new URL(request.url ?? '/', 'http://localhost')
  if (request.method === 'OPTIONS') {
    cors(response)
    response.writeHead(204)
    response.end()
    return
  }
  const parsed = roomFromPath(url.pathname)
  if (!parsed || request.method === undefined) {
    cors(response)
    response.writeHead(200, { 'content-type': 'text/plain' })
    response.end('tabletX sync')
    return
  }
  const exerciseId = url.searchParams.get('exercise') ?? '1'
  const roomId = roomName(parsed.sessionId, exerciseId)
  if (!isRoomName(roomId)) {
    sendJson(response, 400, { error: 'Invalid session' })
    return
  }

  if (request.method === 'POST' && url.pathname.endsWith('/token')) {
    if (!canMint(request)) {
      sendJson(response, 401, { error: 'Unauthorized' })
      return
    }
    const body = JSON.parse(new TextDecoder().decode(await readBody(request)) || '{}') as {
      role?: string
      userId?: string
      name?: string
    }
    const role = body.role === 'tutor' ? 'tutor' : 'student'
    const token = await signRoomToken(authConfig.jwtSecret, {
      sub: body.userId?.trim() || 'dev-user',
      role,
      name: body.name?.trim() || (role === 'tutor' ? 'Tutor' : 'Student'),
      roomId,
    })
    sendJson(response, 200, { token, roomId, expiresIn: 3600 })
    return
  }

  if (request.method === 'GET' && url.pathname.endsWith('/assets')) {
    const key = url.searchParams.get('key') ?? ''
    const exp = Number(url.searchParams.get('exp'))
    const sig = url.searchParams.get('sig') ?? ''
    const granted =
      key.startsWith(`worksheets/${roomId}/`) &&
      Number.isFinite(exp) &&
      exp * 1000 > Date.now() &&
      sig.length > 0 &&
      (await grantMatches(authConfig.jwtSecret, `GET\n${key}\n${exp}`, sig))
    if (granted) {
      const bytes = await store.getAsset(key)
      if (!bytes) {
        sendJson(response, 404, { error: 'Missing worksheet' })
        return
      }
      cors(response)
      response.writeHead(200, { 'content-type': 'application/pdf' })
      response.end(Buffer.from(bytes))
      return
    }
  }

  const claims = await authorizeRequest(request, roomId)
  if (!claims) {
    sendJson(response, 401, { error: 'Unauthorized' })
    return
  }

  if (request.method === 'POST' && url.pathname.endsWith('/assets/sign')) {
    const body = JSON.parse(new TextDecoder().decode(await readBody(request)) || '{}') as { key?: string }
    const key = body.key ?? ''
    if (!key.startsWith(`worksheets/${roomId}/`)) {
      sendJson(response, 404, { error: 'Missing worksheet' })
      return
    }
    sendJson(response, 200, await signedAssetUrl(request, roomId, key))
    return
  }

  if (request.method === 'GET' && url.pathname.endsWith('/state-meta')) {
    const checkpoint = await store.readCheckpoint(roomId)
    sendJson(response, 200, {
      roomId,
      snapshotVersion: checkpoint?.versionSeq ?? 0,
      snapshotKey: checkpoint?.snapshotKey ?? null,
      permissions: { canChangePage: true },
    })
    return
  }

  if (request.method === 'POST' && url.pathname.endsWith('/assets')) {
    const bytes = await readBody(request)
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_UPLOAD_BYTES) {
      sendJson(response, 400, { error: 'PDF must be 20MB or smaller.' })
      return
    }
    const header = new TextDecoder().decode(bytes.subarray(0, 5))
    if (header !== '%PDF-') {
      sendJson(response, 400, { error: 'That file is not a PDF.' })
      return
    }
    const encodedName = request.headers['x-worksheet-name']
    const name = typeof encodedName === 'string' ? decodeURIComponent(encodedName) : 'worksheet.pdf'
    const asset = await store.putAsset(roomId, name, bytes)
    const signed = await signedAssetUrl(request, roomId, asset.key)
    sendJson(response, 200, { ...asset, url: signed.url, exp: signed.exp })
    return
  }

  if (request.method === 'GET' && url.pathname.endsWith('/assets')) {
    const key = url.searchParams.get('key') ?? ''
    if (!key.startsWith(`worksheets/${roomId}/`)) {
      sendJson(response, 404, { error: 'Missing worksheet' })
      return
    }
    const bytes = await store.getAsset(key)
    if (!bytes) {
      sendJson(response, 404, { error: 'Missing worksheet' })
      return
    }
    cors(response)
    response.writeHead(200, { 'content-type': 'application/pdf' })
    response.end(Buffer.from(bytes))
    return
  }

  if (request.method === 'POST' && url.pathname.endsWith('/export')) {
    const bytes = await readBody(request)
    if (bytes.byteLength > MAX_UPLOAD_BYTES) {
      sendJson(response, 400, { error: 'PDF must be 20MB or smaller.' })
      return
    }
    const asset = await store.putAsset(roomId, 'export.pdf', bytes, 'exports')
    await store.log(roomId, 'export', claims.sub)
    if (databaseUrl) await insertPostgresEvent(databaseUrl, roomId, 'export', claims.sub).catch(() => undefined)
    sendJson(response, 202, { key: asset.key, byteSize: asset.byteSize })
    return
  }

  sendJson(response, 404, { error: 'Not found' })
}

async function setupConnection(conn: WebSocket, roomId: string, claims: RoomClaims) {
  conn.binaryType = 'arraybuffer'
  const room = await ensureRoom(roomId)
  if (room.idle) {
    clearTimeout(room.idle)
    room.idle = null
  }
  const peerId = crypto.randomUUID()
  room.conns.set(conn, peerId)
  const keepAlive = setInterval(() => send(conn, room.engine.syncStep1()), 20_000)
  conn.on('message', (data: RawData) => {
    const bytes = toBytes(data)
    if (bytes.byteLength > MAX_FRAME_BYTES) {
      conn.close(1009, 'frame too large')
      return
    }
    try {
      const reply = room.engine.handle(peerId, bytes)
      if (reply) send(conn, reply)
    } catch (error) {
      console.error(`message error in ${roomId}`, error)
    }
  })
  conn.on('close', () => {
    clearInterval(keepAlive)
    room.conns.delete(conn)
    room.engine.leave(peerId)
    void store.log(roomId, 'leave', claims.sub)
    if (databaseUrl) void insertPostgresEvent(databaseUrl, roomId, 'leave', claims.sub).catch(() => undefined)
    if (room.conns.size === 0) scheduleIdle(room)
  })
  const welcome = room.engine.join(peerId, claims)
  for (const message of welcome) send(conn, message)
  void store.log(roomId, 'join', claims.sub)
  if (databaseUrl) void insertPostgresEvent(databaseUrl, roomId, 'join', claims.sub).catch(() => undefined)
  console.log(`joined ${roomId} (${room.conns.size})`)
}

function reject(socket: Duplex, status: number, message: string) {
  socket.write(`HTTP/1.1 ${status} ${message}\r\nConnection: close\r\n\r\n`)
  socket.destroy()
}

const httpServer = createServer((request, response) => {
  void handleHttp(request, response).catch((error: unknown) => {
    console.error(error)
    if (!response.headersSent) sendJson(response, 500, { error: 'Server error' })
  })
})

const wss = new WebSocketServer({ noServer: true })

httpServer.on('upgrade', (request, socket, head) => {
  void (async () => {
    if (!originAllowed(requestOrigin(request), process.env.TABLETX_ORIGIN)) {
      reject(socket, 403, 'Forbidden')
      return
    }
    const url = new URL(request.url ?? '/', 'http://localhost')
    const roomId = decodeURIComponent(url.pathname.replace(/^\//, ''))
    if (!isRoomName(roomId)) {
      reject(socket, 400, 'Bad Request')
      return
    }
    const token = url.searchParams.get('token') ?? ''
    const claims = await resolveClaims(authConfig, token, roomId, {
      userId: url.searchParams.get('userId'),
      role: url.searchParams.get('role'),
      name: url.searchParams.get('name'),
    })
    if (!claims) {
      reject(socket, 401, 'Unauthorized')
      return
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      void setupConnection(ws, roomId, claims)
    })
  })().catch(() => reject(socket, 500, 'Error'))
})

httpServer.listen(port, host, () => {
  console.log(`tabletX sync listening on ws://${host}:${port}`)
})
