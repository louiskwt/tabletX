import type { ReactNode } from 'react'
import type { Role, ToolType } from '../../types/canvas.ts'

const COLORS = ['#1e293b', '#dc2626', '#0f766e', '#1d4ed8', '#f5d90a', '#7c3aed']
const SIZES = [
  { size: 2.5, label: 'Fine' },
  { size: 5, label: 'Medium' },
  { size: 10, label: 'Broad' },
]

export function Toolbar({
  tool,
  color,
  baseSize,
  pencilOnly,
  canUndo,
  canRedo,
  role,
  allowEditStudentInk,
  onTool,
  onColor,
  onSize,
  onPencilOnly,
  onUndo,
  onRedo,
  onAllowEditStudentInk,
}: {
  tool: ToolType
  color: string
  baseSize: number
  pencilOnly: boolean
  canUndo: boolean
  canRedo: boolean
  role: Role
  allowEditStudentInk: boolean
  onTool: (tool: ToolType) => void
  onColor: (color: string) => void
  onSize: (size: number) => void
  onPencilOnly: (value: boolean) => void
  onUndo: () => void
  onRedo: () => void
  onAllowEditStudentInk: (value: boolean) => void
}) {
  return (
    <aside className="toolbar" aria-label="Drawing tools">
      <div className="tool-group" role="radiogroup" aria-label="Tool">
        <ToolButton testId="tool-pen" pressed={tool === 'pen'} label="Pen" onClick={() => onTool('pen')}>
          <PenIcon />
        </ToolButton>
        <ToolButton
          testId="tool-highlighter"
          pressed={tool === 'highlighter'}
          label="Highlighter"
          onClick={() => onTool('highlighter')}
        >
          <MarkIcon />
        </ToolButton>
        <ToolButton testId="tool-eraser" pressed={tool === 'eraser'} label="Eraser" onClick={() => onTool('eraser')}>
          <EraserIcon />
        </ToolButton>
      </div>
      <div className="swatches" role="listbox" aria-label="Color">
        {COLORS.map((swatch) => (
          <button
            key={swatch}
            type="button"
            role="option"
            aria-selected={color === swatch}
            aria-label={swatch}
            className="swatch"
            style={{ background: swatch }}
            onClick={() => onColor(swatch)}
          />
        ))}
      </div>
      <div className="sizes" role="radiogroup" aria-label="Stroke width">
        {SIZES.map((entry) => (
          <button
            key={entry.label}
            type="button"
            aria-label={entry.label}
            aria-pressed={baseSize === entry.size}
            className="size"
            onClick={() => onSize(entry.size)}
          >
            <span style={{ width: entry.size + 4, height: entry.size + 4 }} />
          </button>
        ))}
      </div>
      <div className="tool-group">
        <button type="button" data-testid="undo" aria-label="Undo" disabled={!canUndo} onClick={onUndo}>
          <UndoIcon />
        </button>
        <button type="button" data-testid="redo" aria-label="Redo" disabled={!canRedo} onClick={onRedo}>
          <RedoIcon />
        </button>
      </div>
      <button
        type="button"
        data-testid="pencil-only"
        className="text-toggle"
        aria-pressed={pencilOnly}
        onClick={() => onPencilOnly(!pencilOnly)}
      >
        Pencil only
      </button>
      {role === 'tutor' ? (
        <button
          type="button"
          data-testid="edit-student-ink"
          className="text-toggle"
          aria-pressed={allowEditStudentInk}
          onClick={() => onAllowEditStudentInk(!allowEditStudentInk)}
        >
          Edit student ink
        </button>
      ) : null}
    </aside>
  )
}

function ToolButton({
  testId,
  pressed,
  label,
  onClick,
  children,
}: {
  testId: string
  pressed: boolean
  label: string
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button type="button" data-testid={testId} aria-label={label} aria-pressed={pressed} onClick={onClick}>
      {children}
    </button>
  )
}

function PenIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 20l4.2-1.1L19 8.1 15.9 5 5.1 15.8 4 20z" fill="none" stroke="currentColor" strokeWidth="1.7" />
      <path d="M13.8 7.1l3.1 3.1" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  )
}

function MarkIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 16.5 14.5 7l3 3L8 19.5 5 16.5z" fill="currentColor" opacity="0.35" />
      <path d="M14.5 7l3 3" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  )
}

function EraserIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 15.5 12.2 7.2a2 2 0 0 1 2.8 0l2.8 2.8a2 2 0 0 1 0 2.8L12 20H7.2L4 15.5z" fill="none" stroke="currentColor" strokeWidth="1.7" />
      <path d="M8 20h12" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  )
}

function UndoIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 8H4v4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M4.8 12a7 7 0 1 0 1.6-4.6L4 8" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  )
}

function RedoIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M16 8h4v4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M19.2 12a7 7 0 1 1-1.6-4.6L20 8" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  )
}
