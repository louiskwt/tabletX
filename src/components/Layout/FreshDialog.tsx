export function FreshDialog({
  title,
  body,
  confirmLabel,
  clearLabel,
  cancelLabel,
  busy,
  onConfirm,
  onClear,
  onCancel,
}: {
  title: string
  body: string
  confirmLabel: string
  clearLabel: string
  cancelLabel: string
  busy: boolean
  onConfirm: () => void
  onClear: () => void
  onCancel: () => void
}) {
  return (
    <div className="modal-backdrop" data-testid="fresh-dialog" role="presentation">
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fresh-title"
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !busy) onCancel()
        }}
      >
        <h2 id="fresh-title">{title}</h2>
        <p>{body}</p>
        <div className="modal-actions">
          <button type="button" className="primary" disabled={busy} onClick={onConfirm} autoFocus>
            {busy ? <span className="spinner" aria-hidden="true" /> : null}
            {busy ? 'Exporting' : confirmLabel}
          </button>
          <button type="button" data-testid="fresh-clear" disabled={busy} onClick={onClear}>
            {clearLabel}
          </button>
          <button type="button" data-testid="fresh-cancel" disabled={busy} onClick={onCancel}>
            {cancelLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
