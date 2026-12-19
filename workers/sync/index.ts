import { DurableObject } from 'cloudflare:workers'
import * as Y from 'yjs'
import { authConfigFromEnv, MAX_UPLOAD_BYTES, mintAllowed, originAllowed, resolveClaims } from '../../server/auth.ts'
import type { Checkpoint } from '../../server/checkpoint.ts'
import { RoomEngine } from '../../server/engine.ts'
import { grantMatches, signGrant, signRoomToken } from '../../server/jwt.ts'
import { insertPostgresEvent, upsertPostgresCheckpoint } from '../../server/postgresCheckpoint.ts'
import { isRoomName, roomName } from '../../server/room.ts'

interface Env {
  ROOM: DurableObjectNamespace
  SNAPSHOTS: R2Bucket
  ASSETS?: { fetch(request: Request): Promise<Response> }
  JWT_SECRET?: string
  TABLETX_JWT_SECRET?: string
  TABLETX_TOKEN?: string
  TABLETX_ALLOW_DEV_TOKEN?: string
  TABLETX_PUBLIC_MINT?: string
  TABLETX_ORIGIN?: string
  HYPERDRIVE?: { connectionString: string }
}

const DEBOUNCE_MS = 3000
const MAX_WAIT_MS = 15000

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('origin')
  const allowOrigin = env.TABLETX_ORIGIN && origin && originAllowed(origin, env.TABLETX_ORIGIN) ? origin : '*'
  return {
    'access-control-allow-origin': allowOrigin,
    'access-control-allow-headers': 'authorization, content-type, x-worksheet-name',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
  }
}

function json(request: Request, env: Env, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      ...corsHeaders(request, env),
    },
  })
}

async function signedAssetUrl(request: Request, env: Env, key: string): Promise<{ url: string; exp: number }> {
  const exp = Math.floor(Date.now() / 1000) + 60 * 60
  const secret = authConfigFromEnv(env).jwtSecret
  const sig = await signGrant(secret, `GET\n${key}\n${exp}`)
  const url = new URL(request.url)
  url.pathname = url.pathname.replace(/\/sign$/, '')
  url.searchParams.set('key', key)
  url.searchParams.set('exp', String(exp))
  url.searchParams.set('sig', sig)
  return { url: url.toString(), exp }
}

async function hasAssetGrant(request: Request, env: Env, key: string): Promise<boolean> {
  const url = new URL(request.url)
  const exp = Number(url.searchParams.get('exp'))
  const sig = url.searchParams.get('sig') ?? ''
  if (!Number.isFinite(exp) || exp * 1000 <= Date.now() || !sig) return false
  return grantMatches(authConfigFromEnv(env).jwtSecret, `GET\n${key}\n${exp}`, sig)
}

function bearer(header: string | null): string {
  const match = /^Bearer\s+(.+)$/i.exec(header?.trim() ?? '')
  return match?.[1]?.trim() ?? ''
}

function roomFromRequest(url: URL): string | null {
  const match = /^\/v1\/sessions\/([^/]+)/.exec(url.pathname)
  if (!match?.[1]) return null
  const roomId = roomName(decodeURIComponent(match[1]), url.searchParams.get('exercise') ?? '1')
  return isRoomName(roomId) ? roomId : null
}

async function checkpointOf(bucket: R2Bucket, roomId: string): Promise<Checkpoint | null> {
  const object = await bucket.get(`checkpoints/${roomId}.json`)
  if (!object) return null
  return (await object.json()) as Checkpoint
}

async function frameBytes(data: unknown): Promise<Uint8Array> {
  if (typeof data === 'string') return Uint8Array.from(data, (char) => char.charCodeAt(0))
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
  if (typeof Blob !== 'undefined' && data instanceof Blob) return new Uint8Array(await data.arrayBuffer())
  if (data && typeof data === 'object' && 'arrayBuffer' in data && typeof data.arrayBuffer === 'function') {
    const read = data.arrayBuffer as () => Promise<ArrayBuffer>
    return new Uint8Array(await read())
  }
  return new Uint8Array()
}

export class Room extends DurableObject<Env> {
  private engine: RoomEngine | null = null
  private roomId = ''
  private dirtyAt = 0
  private sockets = new Map<WebSocket, string>()
  private frames: Promise<void> = Promise.resolve()
  private persist: Promise<void> = Promise.resolve()
  private opening: Promise<RoomEngine> | null = null

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected websocket', { status: 426 })
    const url = new URL(request.url)
    const roomId = decodeURIComponent(url.pathname.replace(/^\//, ''))
    if (!isRoomName(roomId)) return new Response('Bad Request', { status: 400 })
    const claims = await resolveClaims(authConfigFromEnv(this.env), url.searchParams.get('token') ?? '', roomId, {
      userId: url.searchParams.get('userId'),
      role: url.searchParams.get('role'),
      name: url.searchParams.get('name'),
    })
    if (!claims) return new Response('Unauthorized', { status: 401 })
    const engine = await this.ensure(roomId)
    const pair = new WebSocketPair()
    const client = pair[0]
    const server = pair[1]
    server.accept()
    const peerId = crypto.randomUUID()
    this.sockets.set(server, peerId)
    for (const message of engine.join(peerId, claims)) this.send(server, message)
    void this.audit(roomId, 'join', claims.sub)
    const keepAlive = setInterval(() => this.send(server, engine.syncStep1()), 20_000)
    server.addEventListener('message', (event) => {
      const data = event.data
      this.frames = this.frames
        .then(async () => {
          const bytes = await frameBytes(data)
          const reply = engine.handle(peerId, bytes)
          if (reply) this.send(server, reply)
        })
        .catch((error: unknown) => {
          console.error(`message error in ${roomId}`, error)
          server.close(1009, 'bad frame')
        })
    })
    server.addEventListener('close', () => {
      clearInterval(keepAlive)
      this.sockets.delete(server)
      engine.leave(peerId)
      void this.audit(roomId, 'leave', claims.sub)
      if (this.sockets.size === 0) {
        this.persist = this.flush()
          .then(() => {
            if (this.sockets.size === 0) this.engine = null
          })
          .catch((error: unknown) => {
            console.error(`flush failed for ${roomId}`, error)
          })
      }
    })
    return new Response(null, { status: 101, webSocket: client })
  }

  async alarm() {
    await this.flush()
  }

  private async ensure(roomId: string): Promise<RoomEngine> {
    await this.persist
    if (this.engine && this.roomId === roomId) return this.engine
    if (!this.opening) {
      const pending = this.openRoom(roomId)
      this.opening = pending
      void pending.finally(() => {
        if (this.opening === pending) this.opening = null
      })
    }
    return this.opening
  }

  private async openRoom(roomId: string): Promise<RoomEngine> {
    const engine = new RoomEngine()
    const latest = await this.env.SNAPSHOTS.get(`snapshots/${roomId}.bin`)
    if (latest) Y.applyUpdate(engine.doc, new Uint8Array(await latest.arrayBuffer()))
    engine.doc.on('update', () => this.noteEdit())
    engine.onBroadcast((message, except) => {
      for (const [socket, peerId] of this.sockets) {
        if (peerId === except) continue
        this.send(socket, message)
      }
    })
    this.engine = engine
    this.roomId = roomId
    return engine
  }

  private noteEdit() {
    const now = Date.now()
    if (this.dirtyAt === 0) this.dirtyAt = now
    const due = Math.min(now + DEBOUNCE_MS, this.dirtyAt + MAX_WAIT_MS)
    void this.ctx.storage.setAlarm(due)
  }

  private send(socket: WebSocket, message: Uint8Array) {
    if (socket.readyState !== WebSocket.OPEN) return
    const buffered = (socket as WebSocket & { bufferedAmount?: number }).bufferedAmount ?? 0
    const copy = new Uint8Array(message.byteLength)
    copy.set(message)
    if (buffered > 512 * 1024 && message[0] === 1) {
      if (this.engine) this.send(socket, this.engine.syncStep1())
      return
    }
    socket.send(copy.buffer)
  }

  private async flush() {
    if (!this.engine || !this.roomId) return
    const roomId = this.roomId
    const bytes = Y.encodeStateAsUpdate(this.engine.doc).slice()
    const previous = await checkpointOf(this.env.SNAPSHOTS, roomId)
    const row: Checkpoint = {
      roomId,
      versionSeq: (previous?.versionSeq ?? 0) + 1,
      snapshotKey: `snapshots/${roomId}/${(previous?.versionSeq ?? 0) + 1}.bin`,
      byteSize: bytes.byteLength,
      updatedAt: new Date().toISOString(),
    }
    await this.env.SNAPSHOTS.put(row.snapshotKey, bytes)
    await this.env.SNAPSHOTS.put(`snapshots/${roomId}.bin`, bytes)
    await this.env.SNAPSHOTS.put(`checkpoints/${roomId}.json`, JSON.stringify(row))
    this.dirtyAt = 0
    const connectionString = this.env.HYPERDRIVE?.connectionString
    if (connectionString) {
      await upsertPostgresCheckpoint(connectionString, row).catch((error: unknown) => console.error(error))
    }
  }

  private async audit(roomId: string, kind: string, actor: string) {
    const connectionString = this.env.HYPERDRIVE?.connectionString
    if (!connectionString) return
    await insertPostgresEvent(connectionString, roomId, kind, actor).catch((error: unknown) => console.error(error))
  }
}

async function readAsset(request: Request, env: Env, key: string): Promise<Response> {
  const object = await env.SNAPSHOTS.get(key)
  if (!object) return json(request, env, { error: 'Missing worksheet' }, 404)
  return new Response(await object.arrayBuffer(), {
    headers: { 'content-type': 'application/pdf', ...corsHeaders(request, env) },
  })
}

async function handleApi(request: Request, env: Env): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(request, env) })
  }
  const url = new URL(request.url)
  const roomId = roomFromRequest(url)
  if (!roomId) return json(request, env, { error: 'Invalid session' }, 400)
  const config = authConfigFromEnv(env)
  if (request.method === 'POST' && url.pathname.endsWith('/token')) {
    if (!mintAllowed(config, bearer(request.headers.get('authorization')))) {
      return json(request, env, { error: 'Unauthorized' }, 401)
    }
    const body = (await request.json().catch(() => ({}))) as { role?: string; userId?: string; name?: string }
    const role = body.role === 'tutor' ? 'tutor' : 'student'
    const token = await signRoomToken(config.jwtSecret, {
      sub: body.userId?.trim() || 'dev-user',
      role,
      name: body.name?.trim() || (role === 'tutor' ? 'Tutor' : 'Student'),
      roomId,
    })
    return json(request, env, { token, roomId, expiresIn: 3600 })
  }
  if (request.method === 'GET' && url.pathname.endsWith('/assets')) {
    const key = url.searchParams.get('key') ?? ''
    if (!key.startsWith(`worksheets/${roomId}/`)) return json(request, env, { error: 'Missing worksheet' }, 404)
    if (await hasAssetGrant(request, env, key)) return readAsset(request, env, key)
  }
  const claims = await resolveClaims(config, bearer(request.headers.get('authorization')), roomId, {
    userId: url.searchParams.get('user'),
    role: url.searchParams.get('role'),
    name: url.searchParams.get('name'),
  })
  if (!claims) return json(request, env, { error: 'Unauthorized' }, 401)
  if (request.method === 'GET' && url.pathname.endsWith('/assets')) {
    const key = url.searchParams.get('key') ?? ''
    if (!key.startsWith(`worksheets/${roomId}/`)) return json(request, env, { error: 'Missing worksheet' }, 404)
    return readAsset(request, env, key)
  }
  if (request.method === 'GET' && url.pathname.endsWith('/state-meta')) {
    const checkpoint = await checkpointOf(env.SNAPSHOTS, roomId)
    return json(request, env, {
      roomId,
      snapshotVersion: checkpoint?.versionSeq ?? 0,
      snapshotKey: checkpoint?.snapshotKey ?? null,
      permissions: { canChangePage: true },
    })
  }
  if (request.method === 'POST' && url.pathname.endsWith('/assets/sign')) {
    const body = (await request.json().catch(() => ({}))) as { key?: string }
    const key = body.key ?? ''
    if (!key.startsWith(`worksheets/${roomId}/`)) return json(request, env, { error: 'Missing worksheet' }, 404)
    return json(request, env, await signedAssetUrl(request, env, key))
  }
  if (request.method === 'POST' && (url.pathname.endsWith('/assets') || url.pathname.endsWith('/export'))) {
    const bytes = new Uint8Array(await request.arrayBuffer())
    const exporting = url.pathname.endsWith('/export')
    if (bytes.byteLength > MAX_UPLOAD_BYTES) {
      return json(request, env, { error: 'PDF must be 20MB or smaller.' }, 400)
    }
    if (!exporting) {
      if (bytes.byteLength === 0) return json(request, env, { error: 'PDF must be 20MB or smaller.' }, 400)
      if (new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-') {
        return json(request, env, { error: 'That file is not a PDF.' }, 400)
      }
    }
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('')
    const key = exporting ? `exports/${roomId}/${Date.now()}.pdf` : `worksheets/${roomId}/${hash}.pdf`
    const encodedName = request.headers.get('x-worksheet-name')
    const name = encodedName ? decodeURIComponent(encodedName) : 'worksheet.pdf'
    await env.SNAPSHOTS.put(key, bytes, { customMetadata: { name } })
    if (exporting) {
      const connectionString = env.HYPERDRIVE?.connectionString
      if (connectionString) {
        await insertPostgresEvent(connectionString, roomId, 'export', claims.sub).catch(() => undefined)
      }
      return json(request, env, { key, byteSize: bytes.byteLength }, 202)
    }
    const signed = await signedAssetUrl(request, env, key)
    return json(request, env, { key, hash, name, byteSize: bytes.byteLength, url: signed.url, exp: signed.exp })
  }
  return json(request, env, { error: 'Not found' }, 404)
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (!originAllowed(request.headers.get('origin'), env.TABLETX_ORIGIN)) {
      return json(request, env, { error: 'Forbidden' }, 403)
    }
    const url = new URL(request.url)
    if (request.headers.get('Upgrade') === 'websocket') {
      const roomId =
        url.pathname === '/v1/ws'
          ? (url.searchParams.get('roomId') ?? '')
          : decodeURIComponent(url.pathname.replace(/^\//, ''))
      if (!isRoomName(roomId)) return new Response('Bad Request', { status: 400 })
      const namespace = env.ROOM as DurableObjectNamespace & {
        getByName?: (name: string, options?: { locationHint?: string }) => DurableObjectStub
      }
      const stub = namespace.getByName
        ? namespace.getByName(roomId, { locationHint: 'apac' })
        : env.ROOM.get(env.ROOM.idFromName(roomId))
      return stub.fetch(request)
    }
    if (url.pathname.startsWith('/v1/')) return handleApi(request, env)
    if (env.ASSETS) return env.ASSETS.fetch(request)
    return handleApi(request, env)
  },
}
