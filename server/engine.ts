import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import * as awarenessProtocol from 'y-protocols/awareness'
import * as syncProtocol from 'y-protocols/sync'
import * as Y from 'yjs'
import type { RoomClaims } from './jwt.ts'

export const MESSAGE_SYNC = 0
export const MESSAGE_AWARENESS = 1
export const MESSAGE_QUERY_AWARENESS = 3
export const MAX_FRAME_BYTES = 8 * 1024 * 1024

type Broadcast = (message: Uint8Array, except: string | null) => void

function scrubAwareness(state: unknown, claims: RoomClaims): unknown {
  if (!state || typeof state !== 'object') return state
  const record = state as Record<string, unknown>
  const user = record.user
  if (!user || typeof user !== 'object') return state
  return {
    ...record,
    user: {
      ...(user as Record<string, unknown>),
      id: claims.sub,
      role: claims.role,
      name: claims.name,
    },
  }
}

export class RoomEngine {
  readonly doc = new Y.Doc()
  readonly awareness: awarenessProtocol.Awareness
  private readonly peers = new Map<string, { claims: RoomClaims; clients: Set<number> }>()
  private broadcast: Broadcast = () => {}

  constructor() {
    this.awareness = new awarenessProtocol.Awareness(this.doc)
    this.awareness.setLocalState(null)
    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      const encoder = encoding.createEncoder()
      encoding.writeVarUint(encoder, MESSAGE_SYNC)
      syncProtocol.writeUpdate(encoder, update)
      this.broadcast(encoding.toUint8Array(encoder), typeof origin === 'string' ? origin : null)
    })
    this.awareness.on(
      'update',
      ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
        const peerId = typeof origin === 'string' ? origin : null
        if (peerId) {
          const peer = this.peers.get(peerId)
          if (peer) {
            for (const id of added) peer.clients.add(id)
            for (const id of removed) peer.clients.delete(id)
          }
        }
        const changed = added.concat(updated, removed)
        if (changed.length === 0) return
        const encoder = encoding.createEncoder()
        encoding.writeVarUint(encoder, MESSAGE_AWARENESS)
        encoding.writeVarUint8Array(encoder, awarenessProtocol.encodeAwarenessUpdate(this.awareness, changed))
        this.broadcast(encoding.toUint8Array(encoder), peerId)
      },
    )
  }

  onBroadcast(listener: Broadcast) {
    this.broadcast = listener
  }

  get peerCount() {
    return this.peers.size
  }

  join(peerId: string, claims: RoomClaims): Uint8Array[] {
    this.peers.set(peerId, { claims, clients: new Set() })
    const messages = [this.syncStep1()]
    const awareness = this.awarenessFrame()
    if (awareness) messages.push(awareness)
    return messages
  }

  leave(peerId: string) {
    const peer = this.peers.get(peerId)
    this.peers.delete(peerId)
    if (!peer || peer.clients.size === 0) return
    awarenessProtocol.removeAwarenessStates(this.awareness, Array.from(peer.clients), null)
  }

  handle(peerId: string, data: Uint8Array): Uint8Array | null {
    if (data.byteLength > MAX_FRAME_BYTES) throw new Error('frame too large')
    const peer = this.peers.get(peerId)
    if (!peer) throw new Error('unknown peer')
    const decoder = decoding.createDecoder(data)
    const encoder = encoding.createEncoder()
    const messageType = decoding.readVarUint(decoder)
    switch (messageType) {
      case MESSAGE_SYNC: {
        encoding.writeVarUint(encoder, MESSAGE_SYNC)
        syncProtocol.readSyncMessage(decoder, encoder, this.doc, peerId)
        return encoding.length(encoder) > 1 ? encoding.toUint8Array(encoder) : null
      }
      case MESSAGE_AWARENESS: {
        const update = awarenessProtocol.modifyAwarenessUpdate(decoding.readVarUint8Array(decoder), (state) =>
          scrubAwareness(state, peer.claims),
        )
        awarenessProtocol.applyAwarenessUpdate(this.awareness, update, peerId)
        return null
      }
      case MESSAGE_QUERY_AWARENESS:
        return this.awarenessFrame()
      default:
        return null
    }
  }

  syncStep1(): Uint8Array {
    const encoder = encoding.createEncoder()
    encoding.writeVarUint(encoder, MESSAGE_SYNC)
    syncProtocol.writeSyncStep1(encoder, this.doc)
    return encoding.toUint8Array(encoder)
  }

  private awarenessFrame(): Uint8Array | null {
    const clients = Array.from(this.awareness.getStates().keys())
    if (clients.length === 0) return null
    const encoder = encoding.createEncoder()
    encoding.writeVarUint(encoder, MESSAGE_AWARENESS)
    encoding.writeVarUint8Array(encoder, awarenessProtocol.encodeAwarenessUpdate(this.awareness, clients))
    return encoding.toUint8Array(encoder)
  }
}

export function createSnapshotScheduler(options: {
  debounceMs?: number
  maxWaitMs?: number
  flush: () => Promise<void>
}) {
  const debounceMs = options.debounceMs ?? 3000
  const maxWaitMs = options.maxWaitMs ?? 15000
  let timer: ReturnType<typeof setTimeout> | null = null
  let startedAt = 0
  let running: Promise<void> | null = null

  const run = () => {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    startedAt = 0
    running = options.flush().finally(() => {
      running = null
    })
    return running
  }

  return {
    schedule() {
      const now = Date.now()
      if (startedAt === 0) startedAt = now
      const remainingMax = maxWaitMs - (now - startedAt)
      const wait = Math.max(0, Math.min(debounceMs, remainingMax))
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        void run()
      }, wait)
    },
    flush: () => running ?? run(),
  }
}
