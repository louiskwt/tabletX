import { createServer, type IncomingMessage } from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import type { Duplex } from 'node:stream'
import { WebSocket, WebSocketServer, type RawData } from 'ws'
import * as Y from 'yjs'
import * as syncProtocol from 'y-protocols/sync'
import * as awarenessProtocol from 'y-protocols/awareness'
import * as encoding from 'lib0/encoding'
import * as decoding from 'lib0/decoding'
import { isRoomName } from './room.ts'

const messageSync = 0
const messageAwareness = 1
const messageQueryAwareness = 3

const token = process.env.TABLETX_TOKEN ?? 'dev'
const port = Number(process.env.PORT ?? 1234)
const host = process.env.HOST ?? '0.0.0.0'

interface Room {
  doc: Y.Doc
  awareness: awarenessProtocol.Awareness
  conns: Map<WebSocket, Set<number>>
}

const rooms = new Map<string, Room>()

function tokensMatch(provided: string, expected: string): boolean {
  const left = Buffer.from(provided)
  const right = Buffer.from(expected)
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}

function send(conn: WebSocket, message: Uint8Array) {
  if (conn.readyState !== WebSocket.OPEN && conn.readyState !== WebSocket.CONNECTING) return
  conn.send(message, (error) => {
    if (error) conn.close()
  })
}

function toBytes(data: RawData): Uint8Array {
  if (Array.isArray(data)) return new Uint8Array(Buffer.concat(data))
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  return new Uint8Array(data)
}

function broadcast(room: Room, message: Uint8Array, except: unknown) {
  for (const conn of room.conns.keys()) {
    if (conn !== except) send(conn, message)
  }
}

function getRoom(name: string): Room {
  const existing = rooms.get(name)
  if (existing) return existing
  const doc = new Y.Doc()
  const awareness = new awarenessProtocol.Awareness(doc)
  awareness.setLocalState(null)
  const conns = new Map<WebSocket, Set<number>>()
  const room: Room = { doc, awareness, conns }
  doc.on('update', (update: Uint8Array, origin: unknown) => {
    const encoder = encoding.createEncoder()
    encoding.writeVarUint(encoder, messageSync)
    syncProtocol.writeUpdate(encoder, update)
    broadcast(room, encoding.toUint8Array(encoder), origin)
  })
  awareness.on(
    'update',
    ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
      if (origin instanceof WebSocket) {
        const controlled = conns.get(origin)
        if (controlled) {
          for (const id of added) controlled.add(id)
          for (const id of removed) controlled.delete(id)
        }
      }
      const changed = added.concat(updated, removed)
      if (changed.length === 0) return
      const encoder = encoding.createEncoder()
      encoding.writeVarUint(encoder, messageAwareness)
      encoding.writeVarUint8Array(encoder, awarenessProtocol.encodeAwarenessUpdate(awareness, changed))
      broadcast(room, encoding.toUint8Array(encoder), origin)
    },
  )
  rooms.set(name, room)
  return room
}

function sendSyncStep1(conn: WebSocket, doc: Y.Doc) {
  const encoder = encoding.createEncoder()
  encoding.writeVarUint(encoder, messageSync)
  syncProtocol.writeSyncStep1(encoder, doc)
  send(conn, encoding.toUint8Array(encoder))
}

function sendAwareness(conn: WebSocket, awareness: awarenessProtocol.Awareness) {
  const clients = Array.from(awareness.getStates().keys())
  if (clients.length === 0) return
  const encoder = encoding.createEncoder()
  encoding.writeVarUint(encoder, messageAwareness)
  encoding.writeVarUint8Array(encoder, awarenessProtocol.encodeAwarenessUpdate(awareness, clients))
  send(conn, encoding.toUint8Array(encoder))
}

function onMessage(conn: WebSocket, room: Room, data: Uint8Array) {
  const decoder = decoding.createDecoder(data)
  const encoder = encoding.createEncoder()
  const messageType = decoding.readVarUint(decoder)
  switch (messageType) {
    case messageSync: {
      encoding.writeVarUint(encoder, messageSync)
      syncProtocol.readSyncMessage(decoder, encoder, room.doc, conn)
      if (encoding.length(encoder) > 1) send(conn, encoding.toUint8Array(encoder))
      break
    }
    case messageAwareness: {
      awarenessProtocol.applyAwarenessUpdate(room.awareness, decoding.readVarUint8Array(decoder), conn)
      break
    }
    case messageQueryAwareness: {
      sendAwareness(conn, room.awareness)
      break
    }
    default:
      break
  }
}

function setupConnection(conn: WebSocket, roomName: string) {
  conn.binaryType = 'arraybuffer'
  const room = getRoom(roomName)
  room.conns.set(conn, new Set())
  const keepAlive = setInterval(() => sendSyncStep1(conn, room.doc), 20_000)
  conn.on('message', (data: RawData) => {
    try {
      onMessage(conn, room, toBytes(data))
    } catch (error) {
      console.error(`message error in ${roomName}`, error)
    }
  })
  conn.on('close', () => {
    clearInterval(keepAlive)
    const controlled = room.conns.get(conn)
    room.conns.delete(conn)
    if (controlled && controlled.size > 0) {
      awarenessProtocol.removeAwarenessStates(room.awareness, Array.from(controlled), null)
    }
  })
  sendSyncStep1(conn, room.doc)
  sendAwareness(conn, room.awareness)
  console.log(`joined ${roomName} (${room.conns.size})`)
}

function reject(socket: Duplex, status: number, message: string) {
  socket.write(`HTTP/1.1 ${status} ${message}\r\nConnection: close\r\n\r\n`)
  socket.destroy()
}

function authorize(request: IncomingMessage): string | null {
  const url = new URL(request.url ?? '/', 'http://localhost')
  const provided = url.searchParams.get('token') ?? ''
  if (!tokensMatch(provided, token)) return null
  const room = decodeURIComponent(url.pathname.replace(/^\//, ''))
  if (!isRoomName(room)) return null
  return room
}

const httpServer = createServer((_request, response) => {
  response.writeHead(200, { 'content-type': 'text/plain' })
  response.end('tabletX sync')
})

const wss = new WebSocketServer({ noServer: true })

httpServer.on('upgrade', (request, socket, head) => {
  const room = authorize(request)
  if (!room) {
    reject(socket, 401, 'Unauthorized')
    return
  }
  wss.handleUpgrade(request, socket, head, (ws) => {
    setupConnection(ws, room)
  })
})

httpServer.listen(port, host, () => {
  console.log(`tabletX sync listening on ws://${host}:${port}`)
})
