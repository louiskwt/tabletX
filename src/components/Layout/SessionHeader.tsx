import { useRef, useState } from 'react'
import type { Role } from '../../types/canvas.ts'
import type { ConnectionLabel } from '../../lib/connection.ts'

export function SessionHeader({
  label,
  name,
  role,
  sessionId,
  exerciseId,
  page,
  pageCount,
  strokeCount,
  follow,
  onFollow,
  onPage,
  onImport,
  onExport,
  exporting,
  importing,
  fileMessage,
}: {
  label: ConnectionLabel
  name: string
  role: Role
  sessionId: string
  exerciseId: string
  page: number
  pageCount: number
  strokeCount: number
  follow: boolean
  onFollow: (value: boolean) => void
  onPage: (page: number) => void
  onImport: (file: File) => void
  onExport: () => void
  exporting: boolean
  importing: boolean
  fileMessage: string | null
}) {
  const [copied, setCopied] = useState<Role | 'error' | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  async function copyInvite(nextRole: Role) {
    const url = new URL(window.location.href)
    url.searchParams.set('role', nextRole)
    url.searchParams.set('name', nextRole === 'tutor' ? 'Tutor' : 'Student')
    url.searchParams.delete('user')
    try {
      await navigator.clipboard.writeText(url.toString())
      setCopied(nextRole)
    } catch {
      setCopied('error')
    }
    window.setTimeout(() => setCopied(null), 1600)
  }

  return (
    <header className="session-header">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true" />
        tabletX
      </div>
      <p className="status" data-state={label}>
        <span className="status-dot" aria-hidden="true" />
        <span data-testid="connection-status">{label}</span>
      </p>
      <p className="who">
        {name}
        <span>{role}</span>
      </p>
      <p className="room">
        {sessionId}
        <span>exercise {exerciseId}</span>
      </p>
      <p className="pages">
        <span data-testid="stroke-count">{strokeCount}</span>
        <span>strokes</span>
        <span className="page-num" data-testid="page-label">
          {page}/{pageCount}
        </span>
      </p>
      <div className="header-actions">
        <button type="button" data-testid="page-prev" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Prev
        </button>
        <button type="button" data-testid="page-next" disabled={page >= pageCount} onClick={() => onPage(page + 1)}>
          Next
        </button>
        {role === 'tutor' ? (
          <button type="button" data-testid="follow" aria-pressed={follow} onClick={() => onFollow(!follow)}>
            Follow student
          </button>
        ) : null}
        <button type="button" disabled={importing || exporting} onClick={() => fileRef.current?.click()}>
          {importing ? <span className="spinner" aria-hidden="true" /> : null}
          {importing ? 'Loading' : 'Import PDF'}
        </button>
        <input
          ref={fileRef}
          data-testid="import-pdf"
          type="file"
          accept="application/pdf,.pdf"
          hidden
          disabled={importing || exporting}
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) onImport(file)
          }}
        />
        <button type="button" data-testid="export-pdf" disabled={exporting || importing} onClick={onExport}>
          {exporting ? <span className="spinner" aria-hidden="true" /> : null}
          {exporting ? 'Exporting' : 'Export PDF'}
        </button>
      </div>
      <div className="header-actions">
        <button type="button" onClick={() => void copyInvite('student')}>
          {copied === 'student' ? 'Copied' : 'Student link'}
        </button>
        <button type="button" onClick={() => void copyInvite('tutor')}>
          {copied === 'tutor' ? 'Copied' : 'Tutor link'}
        </button>
      </div>
      {copied === 'error' ? <p className="copy-error">Could not copy the link.</p> : null}
      {fileMessage ? (
        <p className="copy-error" data-testid="file-message">
          {fileMessage}
        </p>
      ) : null}
    </header>
  )
}
