import { useEffect, useMemo, useState } from 'react'
import { CollaborativeCanvas } from './components/Canvas/CollaborativeCanvas.tsx'
import { Toolbar } from './components/Canvas/Toolbar.tsx'
import { FreshDialog } from './components/Layout/FreshDialog.tsx'
import { SessionHeader } from './components/Layout/SessionHeader.tsx'
import { useYjsSession } from './hooks/useYjsSession.ts'
import { httpOrigin } from './lib/assets.ts'
import { downloadPdf, exportFileName, exportSessionPdf } from './lib/exportPdf.ts'
import { defaultServerUrl, parseSessionSearch } from './lib/sessionParams.ts'
import { sanitizeId } from './lib/room.ts'
import { hasVisibleInk } from './lib/sessionWork.ts'
import { fileNameFromUrl, pdfRejection } from './lib/worksheetFile.ts'
import { ROLE_COLOR, type Role, type ToolType } from './types/canvas.ts'

function resolveUserId(role: Role, requested: string | null): string {
  const fromQuery = sanitizeId(requested, '')
  if (fromQuery) return fromQuery
  const key = `tabletx-user:${role}`
  const existing = sanitizeId(localStorage.getItem(key), '')
  if (existing) return existing
  const created = crypto.randomUUID().replace(/-/g, '').slice(0, 12)
  localStorage.setItem(key, created)
  return created
}

function App() {
  const [config] = useState(() => {
    const params = new URLSearchParams(window.location.search)
    const role: Role = params.get('role') === 'tutor' ? 'tutor' : 'student'
    return parseSessionSearch(window.location.search, {
      userId: resolveUserId(role, params.get('user')),
      serverUrl: defaultServerUrl(window.location.protocol, window.location.hostname),
    })
  })
  const [tool, setTool] = useState<ToolType>('pen')
  const [color, setColor] = useState(ROLE_COLOR[config.role])
  const [baseSize, setBaseSize] = useState(5)
  const [pencilOnly, setPencilOnly] = useState(() => window.matchMedia('(pointer: coarse)').matches)
  const [follow, setFollow] = useState(false)
  const [allowEditStudentInk, setAllowEditStudentInk] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [importing, setImporting] = useState(false)
  const [fileMessage, setFileMessage] = useState<string | null>(null)
  const [pendingImport, setPendingImport] = useState<{ name: string; bytes: Uint8Array } | null>(null)
  const user = useMemo(
    () => ({ id: config.userId, name: config.name, role: config.role, color }),
    [config, color],
  )
  const session = useYjsSession({
    sessionId: config.sessionId,
    exerciseId: config.exerciseId,
    user,
    serverUrl: config.serverUrl,
    token: config.token,
  })
  const { undo, redo, importWorksheet, worksheetBytes, staleSession, keepSession, clearSession } = session
  const fetchingPdf = Boolean(config.pdfUrl) && !worksheetBytes && !fileMessage
  const visibleStrokeCount = session.strokes.filter(
    (stroke) => !stroke.isDeleted && stroke.page === session.page && stroke.tool !== 'eraser',
  ).length

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return
      const meta = event.metaKey || event.ctrlKey
      if (meta && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        if (event.shiftKey) redo()
        else undo()
        return
      }
      if (meta || event.altKey) return
      const key = event.key.toLowerCase()
      if (key === 'p') setTool('pen')
      if (key === 'h') setTool('highlighter')
      if (key === 'e') setTool('eraser')
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [undo, redo])

  useEffect(() => {
    if (!config.pdfUrl || worksheetBytes) return
    let cancelled = false
    const url = config.pdfUrl
    void (async () => {
      try {
        const response = await fetch(url)
        if (!response.ok) throw new Error('fetch failed')
        const bytes = new Uint8Array(await response.arrayBuffer())
        if (cancelled) return
        const name = fileNameFromUrl(url)
        const rejection = pdfRejection(name, bytes)
        if (rejection) {
          setFileMessage(rejection)
          return
        }
        void importWorksheet(name, bytes, 'ifEmpty')
      } catch {
        if (!cancelled) setFileMessage('Could not fetch the PDF from the link.')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [config.pdfUrl, worksheetBytes, importWorksheet])

  async function commitImport(name: string, bytes: Uint8Array) {
    setPendingImport(null)
    setImporting(true)
    const ok = await importWorksheet(name, bytes)
    setImporting(false)
    setFileMessage(ok ? null : 'Could not import that PDF.')
  }

  async function onImport(file: File) {
    setImporting(true)
    setFileMessage(null)
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const rejection = pdfRejection(file.name, bytes)
      if (rejection) {
        setFileMessage(rejection)
        return
      }
      if (hasVisibleInk(session.strokes)) {
        setPendingImport({ name: file.name, bytes })
        return
      }
      const ok = await importWorksheet(file.name, bytes)
      setFileMessage(ok ? null : 'Could not import that PDF.')
    } finally {
      setImporting(false)
    }
  }

  async function exportCurrent(): Promise<boolean> {
    setExporting(true)
    setFileMessage(null)
    try {
      const bytes = await exportSessionPdf({ source: worksheetBytes, strokes: session.strokes })
      downloadPdf(bytes, exportFileName(config.sessionId, config.exerciseId))
      const exportUrl = new URL(`${httpOrigin(config.serverUrl)}/v1/sessions/${encodeURIComponent(config.sessionId)}/export`)
      exportUrl.searchParams.set('exercise', config.exerciseId)
      await fetch(exportUrl, {
        method: 'POST',
        headers: { authorization: `Bearer ${session.credential}`, 'content-type': 'application/pdf' },
        body: bytes.slice().buffer,
      }).catch(() => undefined)
      return true
    } catch {
      setFileMessage('Could not export the PDF.')
      return false
    } finally {
      setExporting(false)
    }
  }

  async function confirmFresh() {
    const saved = await exportCurrent()
    if (!saved) return
    if (pendingImport) await commitImport(pendingImport.name, pendingImport.bytes)
    else clearSession()
  }

  useEffect(() => {
    window.__tabletx = {
      disconnect: session.disconnect,
      connect: session.connect,
      status: session.label,
      visibleStrokeCount,
    }
    return () => {
      delete window.__tabletx
    }
  }, [session, visibleStrokeCount])

  return (
    <div className="app">
      <SessionHeader
        label={session.label}
        name={config.name}
        role={config.role}
        sessionId={config.sessionId}
        exerciseId={config.exerciseId}
        page={session.page}
        pageCount={session.pageCount}
        strokeCount={visibleStrokeCount}
        follow={follow}
        onFollow={setFollow}
        onPage={session.setPage}
        onImport={(file) => void onImport(file)}
        onExport={() => void exportCurrent()}
        exporting={exporting}
        importing={importing || fetchingPdf}
        fileMessage={fileMessage}
      />
      <div className="workspace">
        <Toolbar
          tool={tool}
          color={color}
          baseSize={baseSize}
          pencilOnly={pencilOnly}
          canUndo={session.canUndo}
          canRedo={session.canRedo}
          role={config.role}
          allowEditStudentInk={allowEditStudentInk}
          onTool={setTool}
          onColor={setColor}
          onSize={setBaseSize}
          onPencilOnly={setPencilOnly}
          onUndo={session.undo}
          onRedo={session.redo}
          onAllowEditStudentInk={setAllowEditStudentInk}
        />
        <CollaborativeCanvas
          session={session}
          tool={tool}
          color={color}
          baseSize={baseSize}
          pencilOnly={pencilOnly}
          follow={follow}
          allowEditStudentInk={allowEditStudentInk}
          role={config.role}
          userId={config.userId}
          imageUrl={config.imageUrl}
          preparingPdf={importing || fetchingPdf}
          exporting={exporting}
        />
      </div>
      {pendingImport || staleSession ? (
        <FreshDialog
          title={pendingImport ? 'Start fresh with this PDF?' : 'Start this session fresh?'}
          body={
            pendingImport
              ? 'Importing clears the marks already on the page. Export them first if you want to keep them.'
              : 'Marks from the last visit are still on this page. Export them before clearing the session.'
          }
          confirmLabel={pendingImport ? 'Export and import' : 'Export and start fresh'}
          clearLabel={pendingImport ? 'Import and clear' : 'Start fresh'}
          cancelLabel={pendingImport ? 'Cancel' : 'Keep marks'}
          busy={exporting}
          onConfirm={() => void confirmFresh()}
          onClear={() => {
            if (pendingImport) void commitImport(pendingImport.name, pendingImport.bytes)
            else clearSession()
          }}
          onCancel={() => {
            if (pendingImport) setPendingImport(null)
            else keepSession()
          }}
        />
      ) : null}
    </div>
  )
}

export default App
