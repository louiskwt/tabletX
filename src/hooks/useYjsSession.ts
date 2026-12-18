import { useCallback, useEffect, useRef, useState } from 'react'
import { IndexeddbPersistence } from 'y-indexeddb'
import { WebsocketProvider } from 'y-websocket'
import * as Y from 'yjs'
import type { PeerPresence, Role, Stroke, UserAwarenessState } from '../types/canvas.ts'
import type { ConnectionLabel, SocketStatus } from '../lib/connection.ts'
import { connectionLabel } from '../lib/connection.ts'
import { worldSizeForPage, type PageBox } from '../lib/pdfCoordinates.ts'
import { canChangePage, canEraseStroke } from '../lib/permissions.ts'
import { roomName } from '../lib/room.ts'
import { hasVisibleInk } from '../lib/sessionWork.ts'
import { pdfRejection } from '../lib/worksheetFile.ts'
import {
  clearSessionWork,
  commitStroke as commitStrokeToDoc,
  ensureMeta,
  getMeta,
  getStrokes,
  getWorksheet,
  readEpoch,
  readMeta,
  readStrokes,
  readWorksheetBytes,
  readWorksheetName,
  replaceWorksheet,
  setStrokeDeleted,
  writeMeta,
  writePageLayout,
  writeWorksheet,
} from '../lib/yjsSchema.ts'

export interface SessionUser {
  id: string
  name: string
  role: Role
  color: string
}

export interface YjsSession {
  strokes: Stroke[]
  peers: PeerPresence[]
  status: SocketStatus
  label: ConnectionLabel
  synced: boolean
  page: number
  pageCount: number
  pageBoxes: PageBox[]
  width: number
  height: number
  worksheetName: string | null
  worksheetBytes: Uint8Array | null
  canUndo: boolean
  canRedo: boolean
  commitStroke: (stroke: Stroke) => void
  eraseStroke: (id: string, allowEditStudentInk: boolean) => void
  undo: () => void
  redo: () => void
  setPage: (page: number) => void
  setPageLayout: (boxes: PageBox[]) => void
  importWorksheet: (name: string, bytes: Uint8Array, mode?: 'replace' | 'ifEmpty') => boolean
  staleSession: boolean
  keepSession: () => void
  clearSession: () => void
  setLocalAwareness: (patch: Partial<UserAwarenessState>) => void
  disconnect: () => void
  connect: () => void
}

interface SharedSession {
  doc: Y.Doc
  provider: WebsocketProvider
  persistence: IndexeddbPersistence
  undoManager: Y.UndoManager
  refs: number
  destroyTimer: number
}

const sharedSessions = new Map<string, SharedSession>()

function sessionKey(room: string, user: SessionUser, serverUrl: string, token: string) {
  return `${serverUrl}|${token}|${room}|${user.id}|${user.role}`
}

function waitForSync(provider: WebsocketProvider, timeoutMs: number) {
  if (provider.synced) return Promise.resolve()
  return new Promise<void>((resolve) => {
    const finish = () => {
      provider.off('sync', onSync)
      window.clearTimeout(timer)
      resolve()
    }
    const onSync = (synced: boolean) => {
      if (synced) finish()
    }
    provider.on('sync', onSync)
    const timer = window.setTimeout(finish, timeoutMs)
  })
}

function acquire(room: string, user: SessionUser, serverUrl: string, token: string): SharedSession {
  const key = sessionKey(room, user, serverUrl, token)
  const existing = sharedSessions.get(key)
  if (existing) {
    window.clearTimeout(existing.destroyTimer)
    existing.refs += 1
    return existing
  }
  const doc = new Y.Doc()
  const provider = new WebsocketProvider(serverUrl, room, doc, {
    params: { token, userId: user.id, role: user.role, name: user.name },
    connect: true,
  })
  const persistence = new IndexeddbPersistence(room, doc)
  const undoManager = new Y.UndoManager(getStrokes(doc), {
    trackedOrigins: new Set([doc.clientID]),
    captureTimeout: 0,
  })
  const shared: SharedSession = {
    doc,
    provider,
    persistence,
    undoManager,
    refs: 1,
    destroyTimer: 0,
  }
  sharedSessions.set(key, shared)
  void Promise.all([
    Promise.race([
      persistence.whenSynced.catch(() => undefined),
      new Promise((resolve) => window.setTimeout(resolve, 4000)),
    ]),
    waitForSync(provider, 4000),
  ]).then(() => {
    if (sharedSessions.get(key) === shared) ensureMeta(doc)
  })
  return shared
}

function release(key: string) {
  const shared = sharedSessions.get(key)
  if (!shared) return
  shared.refs -= 1
  if (shared.refs > 0) return
  shared.destroyTimer = window.setTimeout(() => {
    const current = sharedSessions.get(key)
    if (!current || current.refs > 0) return
    sharedSessions.delete(key)
    current.undoManager.destroy()
    current.provider.destroy()
    void current.persistence.destroy()
    current.doc.destroy()
  }, 0)
}

function readPeers(provider: WebsocketProvider, localId: number): PeerPresence[] {
  const peers: PeerPresence[] = []
  provider.awareness.getStates().forEach((state, clientId) => {
    if (clientId === localId || !state || typeof state !== 'object' || !('user' in state)) return
    const typed = state as UserAwarenessState
    if (!typed.user?.id) return
    peers.push({ clientId, state: typed })
  })
  return peers
}

export function useYjsSession(options: {
  sessionId: string
  exerciseId: string
  user: SessionUser
  serverUrl: string
  token: string
}): YjsSession {
  const { sessionId, exerciseId, user, serverUrl, token } = options
  const room = roomName(sessionId, exerciseId)
  const key = sessionKey(room, user, serverUrl, token)
  const userRef = useRef(user)
  const sharedRef = useRef<SharedSession | null>(null)
  const awarenessRef = useRef<WebsocketProvider['awareness'] | null>(null)
  const pendingRef = useRef<UserAwarenessState | null>(null)
  const frameRef = useRef(0)

  const [strokes, setStrokes] = useState<Stroke[]>([])
  const [peers, setPeers] = useState<PeerPresence[]>([])
  const [status, setStatus] = useState<SocketStatus>('connecting')
  const [synced, setSynced] = useState(false)
  const [page, setPageState] = useState(1)
  const [pageCount, setPageCountState] = useState(1)
  const [pageBoxes, setPageBoxes] = useState<PageBox[]>([])
  const [width, setWidth] = useState(1000)
  const [height, setHeight] = useState(1414)
  const [worksheetName, setWorksheetName] = useState<string | null>(null)
  const [worksheetBytes, setWorksheetBytes] = useState<Uint8Array | null>(null)
  const [staleSession, setStaleSession] = useState(false)
  const openKey = `tabletx-open:${room}`
  const [canUndo, setCanUndo] = useState(false)
  const [canRedo, setCanRedo] = useState(false)

  const setLocalAwareness = useCallback((patch: Partial<UserAwarenessState>) => {
    const previous = pendingRef.current
    const next: UserAwarenessState = {
      user: patch.user ?? previous?.user ?? userRef.current,
      cursor: patch.cursor !== undefined ? patch.cursor : (previous?.cursor ?? null),
      activeStroke: patch.activeStroke !== undefined ? patch.activeStroke : (previous?.activeStroke ?? null),
      viewport: patch.viewport ?? previous?.viewport,
    }
    pendingRef.current = next
    if (frameRef.current) return
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = 0
      awarenessRef.current?.setLocalState(pendingRef.current)
    })
  }, [])

  useEffect(() => {
    userRef.current = user
  }, [user])

  useEffect(() => {
    setLocalAwareness({ user })
  }, [user, setLocalAwareness])

  useEffect(() => {
    let cancelled = false
    const actor = userRef.current
    const shared = acquire(room, actor, serverUrl, token)
    sharedRef.current = shared
    awarenessRef.current = shared.provider.awareness
    const { doc, provider, undoManager, persistence } = shared
    let trackedEpoch = readEpoch(doc)

    const publishDoc = () => {
      if (cancelled) return
      setStrokes(readStrokes(getStrokes(doc)))
      const meta = readMeta(doc)
      const world = worldSizeForPage(meta.pageBoxes, meta.page)
      setPageState(meta.page)
      setPageCountState(meta.pageCount)
      setPageBoxes(meta.pageBoxes)
      setWidth(world.width)
      setHeight(world.height)
      const nextEpoch = readEpoch(doc)
      if (nextEpoch !== trackedEpoch) {
        trackedEpoch = nextEpoch
        undoManager.clear()
      }
    }
    const publishWorksheet = () => {
      if (cancelled) return
      setWorksheetName(readWorksheetName(doc))
      setWorksheetBytes(readWorksheetBytes(doc))
    }
    const publishPeers = () => {
      if (cancelled) return
      setPeers(readPeers(provider, doc.clientID))
    }
    const onAwareness = () => {
      publishPeers()
      if (provider.awareness.getStates().size > 1) {
        sessionStorage.setItem(openKey, '1')
        setStaleSession(false)
      }
    }
    const publishStacks = () => {
      if (cancelled) return
      setCanUndo(undoManager.canUndo())
      setCanRedo(undoManager.canRedo())
    }
    const onStatus = (event: { status: SocketStatus }) => {
      if (!cancelled) setStatus(event.status)
    }
    const onSync = (isSynced: boolean) => {
      if (!cancelled) setSynced(isSynced)
    }

    getStrokes(doc).observeDeep(publishDoc)
    getMeta(doc).observe(publishDoc)
    getWorksheet(doc).observe(publishWorksheet)
    provider.awareness.on('change', onAwareness)
    provider.on('status', onStatus)
    provider.on('sync', onSync)
    undoManager.on('stack-item-added', publishStacks)
    undoManager.on('stack-item-popped', publishStacks)
    undoManager.on('stack-cleared', publishStacks)
    publishDoc()
    publishWorksheet()
    publishPeers()
    publishStacks()
    setStatus(provider.wsconnected ? 'connected' : provider.wsconnecting ? 'connecting' : 'disconnected')
    setSynced(provider.synced)
    if (pendingRef.current) provider.awareness.setLocalState(pendingRef.current)
    else provider.awareness.setLocalState({ user: actor, cursor: null, activeStroke: null })

    const markOpen = () => sessionStorage.setItem(openKey, '1')
    void Promise.all([
      persistence.whenSynced.catch(() => undefined),
      waitForSync(provider, 4000),
    ]).then(() => {
      window.setTimeout(() => {
        if (cancelled) return
        const alone = provider.awareness.getStates().size <= 1
        const leftover =
          hasVisibleInk(readStrokes(getStrokes(doc))) || readWorksheetBytes(doc) !== null
        const continuing = sessionStorage.getItem(openKey) === '1'
        if (!continuing && alone && leftover) {
          setStaleSession(true)
          return
        }
        markOpen()
      }, 300)
    })

    return () => {
      cancelled = true
      if (frameRef.current) {
        window.cancelAnimationFrame(frameRef.current)
        frameRef.current = 0
      }
      getStrokes(doc).unobserveDeep(publishDoc)
      getMeta(doc).unobserve(publishDoc)
      getWorksheet(doc).unobserve(publishWorksheet)
      provider.awareness.off('change', onAwareness)
      provider.off('status', onStatus)
      provider.off('sync', onSync)
      undoManager.off('stack-item-added', publishStacks)
      undoManager.off('stack-item-popped', publishStacks)
      undoManager.off('stack-cleared', publishStacks)
      sharedRef.current = null
      awarenessRef.current = null
      release(key)
    }
  }, [room, serverUrl, token, key, openKey])

  const commitStroke = useCallback((draft: Stroke) => {
    const shared = sharedRef.current
    const actor = userRef.current
    if (!shared) return
    commitStrokeToDoc(shared.doc, { ...draft, userId: actor.id, role: actor.role })
  }, [])

  const eraseStroke = useCallback((id: string, allowEditStudentInk: boolean) => {
    const shared = sharedRef.current
    const actor = userRef.current
    if (!shared) return
    const stroke = readStrokes(getStrokes(shared.doc)).find((item) => item.id === id)
    if (!stroke || stroke.isDeleted) return
    if (!canEraseStroke({ userId: actor.id, role: actor.role, allowEditStudentInk }, stroke)) return
    setStrokeDeleted(shared.doc, id, true)
  }, [])

  const undo = useCallback(() => {
    sharedRef.current?.undoManager.undo()
  }, [])

  const redo = useCallback(() => {
    sharedRef.current?.undoManager.redo()
  }, [])

  const setPage = useCallback((nextPage: number) => {
    const shared = sharedRef.current
    const actor = userRef.current
    if (!shared || !canChangePage(actor.role)) return
    const count = Math.max(1, readMeta(shared.doc).pageCount)
    const clamped = Math.min(count, Math.max(1, Math.round(nextPage)))
    if (clamped === readMeta(shared.doc).page) return
    writeMeta(shared.doc, 'page', clamped)
  }, [])

  const setPageLayout = useCallback((boxes: PageBox[]) => {
    const shared = sharedRef.current
    if (!shared) return
    writePageLayout(shared.doc, boxes)
  }, [])

  const markOpen = useCallback(() => {
    sessionStorage.setItem(openKey, '1')
    setStaleSession(false)
  }, [openKey])

  const importWorksheet = useCallback((name: string, bytes: Uint8Array, mode: 'replace' | 'ifEmpty' = 'replace') => {
    const shared = sharedRef.current
    if (!shared) return false
    if (pdfRejection(name, bytes)) return false
    if (mode === 'ifEmpty') {
      if (readWorksheetBytes(shared.doc)) return false
      writeWorksheet(shared.doc, name, bytes)
      return true
    }
    replaceWorksheet(shared.doc, name, bytes)
    shared.undoManager.clear()
    markOpen()
    return true
  }, [markOpen])

  const keepSession = useCallback(() => {
    markOpen()
  }, [markOpen])

  const clearSession = useCallback(() => {
    const shared = sharedRef.current
    if (!shared) return
    clearSessionWork(shared.doc)
    shared.undoManager.clear()
    markOpen()
  }, [markOpen])

  const disconnect = useCallback(() => {
    sharedRef.current?.provider.disconnect()
  }, [])

  const connect = useCallback(() => {
    sharedRef.current?.provider.connect()
  }, [])

  return {
    strokes,
    peers,
    status,
    label: connectionLabel(status, synced),
    synced,
    page,
    pageCount,
    pageBoxes,
    width,
    height,
    worksheetName,
    worksheetBytes,
    canUndo,
    canRedo,
    commitStroke,
    eraseStroke,
    undo,
    redo,
    setPage,
    setPageLayout,
    importWorksheet,
    staleSession,
    keepSession,
    clearSession,
    setLocalAwareness,
    disconnect,
    connect,
  }
}
