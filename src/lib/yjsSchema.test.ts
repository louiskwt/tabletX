import { afterEach, describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import type { Stroke } from '../types/canvas.ts'
import {
  commitStroke,
  getStrokes,
  readMeta,
  readStrokes,
  readWorksheetBytes,
  readWorksheetName,
  setStrokeDeleted,
  writeMeta,
  clearSessionWork,
  replaceWorksheet,
  writePageLayout,
  writeWorksheet,
} from './yjsSchema.ts'

function link(left: Y.Doc, right: Y.Doc) {
  left.on('update', (update: Uint8Array, origin: unknown) => {
    if (origin === 'remote') return
    Y.applyUpdate(right, update, 'remote')
  })
  right.on('update', (update: Uint8Array, origin: unknown) => {
    if (origin === 'remote') return
    Y.applyUpdate(left, update, 'remote')
  })
}

function stroke(id: string, userId: string, role: Stroke['role']): Stroke {
  return {
    id,
    userId,
    role,
    tool: 'pen',
    color: role === 'tutor' ? '#dc2626' : '#1e293b',
    baseSize: 4,
    page: 1,
    createdAt: 1,
    points: [
      { x: 1, y: 2, pressure: 0.4, t: 0 },
      { x: 20, y: 30, pressure: 0.8, t: 16 },
    ],
  }
}

function visibleIds(doc: Y.Doc) {
  return readStrokes(getStrokes(doc))
    .filter((item) => !item.isDeleted)
    .map((item) => item.id)
}

describe('yjs strokes', () => {
  const docs: Y.Doc[] = []

  afterEach(() => {
    for (const doc of docs) doc.destroy()
    docs.length = 0
  })

  it('syncs a commit and a tombstone, and undo removes only the local stroke', () => {
    const student = new Y.Doc()
    const tutor = new Y.Doc()
    docs.push(student, tutor)
    link(student, tutor)
    const undo = new Y.UndoManager(getStrokes(student), {
      trackedOrigins: new Set([student.clientID]),
      captureTimeout: 0,
    })

    commitStroke(student, stroke('student-stroke', 'ada', 'student'))
    commitStroke(tutor, stroke('tutor-stroke', 'lee', 'tutor'))

    expect(visibleIds(student).sort()).toEqual(['student-stroke', 'tutor-stroke'])
    expect(visibleIds(tutor).sort()).toEqual(['student-stroke', 'tutor-stroke'])
    const stored = readStrokes(getStrokes(tutor)).find((item) => item.id === 'student-stroke')
    expect(stored?.points[1]).toMatchObject({ x: 20, y: 30, pressure: 0.8 })

    undo.undo()
    expect(visibleIds(student)).toEqual(['tutor-stroke'])
    expect(visibleIds(tutor)).toEqual(['tutor-stroke'])

    commitStroke(student, stroke('student-stroke', 'ada', 'student'))
    setStrokeDeleted(student, 'student-stroke', true)
    expect(readStrokes(getStrokes(tutor)).find((item) => item.id === 'student-stroke')?.isDeleted).toBe(true)
    undo.undo()
    expect(readStrokes(getStrokes(student)).find((item) => item.id === 'student-stroke')?.isDeleted).toBe(false)
    expect(readStrokes(getStrokes(tutor)).find((item) => item.id === 'student-stroke')?.isDeleted).toBe(false)
  })

  it('shares worksheet bytes and clamps the page when the file gets shorter', () => {
    const student = new Y.Doc()
    const tutor = new Y.Doc()
    docs.push(student, tutor)
    link(student, tutor)
    const undo = new Y.UndoManager(getStrokes(student), {
      trackedOrigins: new Set([student.clientID]),
      captureTimeout: 0,
    })
    const bytes = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 1, 2, 3])
    writeWorksheet(student, 'sheet.pdf', bytes)
    bytes[5] = 9
    writePageLayout(student, [
      { width: 200, height: 300 },
      { width: 210, height: 310 },
    ])
    writeMeta(student, 'page', 2)

    expect(readWorksheetName(tutor)).toBe('sheet.pdf')
    expect(Array.from(readWorksheetBytes(tutor) ?? [])).toEqual([0x25, 0x50, 0x44, 0x46, 0x2d, 1, 2, 3])
    expect(readMeta(tutor).page).toBe(2)
    expect(readMeta(tutor).pageBoxes[1]).toEqual({ width: 210, height: 310 })

    undo.undo()
    expect(readWorksheetBytes(student)?.byteLength).toBe(8)

    writePageLayout(student, [{ width: 100, height: 120 }])
    expect(readMeta(student).page).toBe(1)
    expect(readMeta(tutor).pageCount).toBe(1)
  })

  it('clears previous ink when a PDF replaces the page', () => {
    const student = new Y.Doc()
    const tutor = new Y.Doc()
    docs.push(student, tutor)
    link(student, tutor)
    const undo = new Y.UndoManager(getStrokes(student), {
      trackedOrigins: new Set([student.clientID]),
      captureTimeout: 0,
    })
    commitStroke(student, stroke('old-mark', 'ada', 'student'))
    writeMeta(student, 'page', 2)
    const bytes = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 9])
    replaceWorksheet(student, 'exam.pdf', bytes)
    undo.clear()
    undo.undo()

    expect(visibleIds(student)).toEqual([])
    expect(visibleIds(tutor)).toEqual([])
    expect(readMeta(tutor).page).toBe(1)
    expect(readWorksheetName(tutor)).toBe('exam.pdf')
    expect(Array.from(readWorksheetBytes(tutor) ?? [])).toEqual(Array.from(bytes))

    clearSessionWork(tutor)
    expect(readWorksheetBytes(student)).toBeNull()
    expect(visibleIds(student)).toEqual([])
    expect(readMeta(student).pageCount).toBe(1)
  })
})
