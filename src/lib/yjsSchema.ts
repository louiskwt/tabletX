import * as Y from 'yjs'
import { boxesMatch, type PageBox } from './pdfCoordinates.ts'
import { WORLD_HEIGHT, WORLD_WIDTH } from '../types/canvas.ts'
import type { Role, Stroke, StrokePoint, ToolType } from '../types/canvas.ts'

const META_ORIGIN = 'meta'

export interface SessionMeta {
  title: string
  page: number
  pageCount: number
  width: number
  height: number
  pageBoxes: PageBox[]
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function isRole(value: unknown): value is Role {
  return value === 'student' || value === 'tutor'
}

function isTool(value: unknown): value is ToolType {
  return value === 'pen' || value === 'highlighter' || value === 'eraser'
}

function readPageBoxes(value: unknown): PageBox[] {
  if (!Array.isArray(value)) return []
  const boxes: PageBox[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const box = item as PageBox
    if (typeof box.width !== 'number' || typeof box.height !== 'number') continue
    if (box.width <= 0 || box.height <= 0) continue
    boxes.push({ width: box.width, height: box.height })
  }
  return boxes
}

function asBytes(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array && value.byteLength > 0) return new Uint8Array(value)
  if (value instanceof ArrayBuffer && value.byteLength > 0) return new Uint8Array(value)
  return null
}

function isPoint(value: unknown): value is StrokePoint {
  if (!value || typeof value !== 'object') return false
  const point = value as StrokePoint
  return (
    typeof point.x === 'number' &&
    typeof point.y === 'number' &&
    typeof point.pressure === 'number' &&
    typeof point.t === 'number'
  )
}

export function getMeta(doc: Y.Doc): Y.Map<unknown> {
  return doc.getMap('meta')
}

export function getStrokes(doc: Y.Doc): Y.Array<Y.Map<unknown>> {
  return doc.getArray('strokes')
}

export function getWorksheet(doc: Y.Doc): Y.Map<unknown> {
  return doc.getMap('worksheet')
}

export function readMeta(doc: Y.Doc): SessionMeta {
  const meta = getMeta(doc)
  return {
    title: typeof meta.get('title') === 'string' ? (meta.get('title') as string) : 'Exercise',
    page: Math.max(1, Math.round(asNumber(meta.get('page'), 1))),
    pageCount: Math.max(1, Math.round(asNumber(meta.get('pageCount'), 1))),
    width: asNumber(meta.get('width'), WORLD_WIDTH),
    height: asNumber(meta.get('height'), WORLD_HEIGHT),
    pageBoxes: readPageBoxes(meta.get('pageBoxes')),
  }
}

export function readWorksheetName(doc: Y.Doc): string | null {
  const name = getWorksheet(doc).get('name')
  return typeof name === 'string' && name.length > 0 ? name : null
}

export function readWorksheetBytes(doc: Y.Doc): Uint8Array | null {
  return asBytes(getWorksheet(doc).get('bytes'))
}

export interface WorksheetAsset {
  name: string
  key: string
  hash: string
}

export function readWorksheetAsset(doc: Y.Doc): WorksheetAsset | null {
  const worksheet = getWorksheet(doc)
  const name = worksheet.get('name')
  const key = worksheet.get('key')
  const hash = worksheet.get('hash')
  if (typeof name !== 'string' || typeof key !== 'string' || typeof hash !== 'string') return null
  if (!name || !key || !hash) return null
  return { name, key, hash }
}

function writeAssetFields(worksheet: Y.Map<unknown>, name: string, key: string, hash: string) {
  worksheet.set('name', name)
  worksheet.set('key', key)
  worksheet.set('hash', hash)
  worksheet.delete('bytes')
}

export function readEpoch(doc: Y.Doc): number {
  return asNumber(getMeta(doc).get('epoch'), 0)
}

function resetPage(meta: Y.Map<unknown>) {
  meta.set('page', 1)
  meta.set('pageCount', 1)
  meta.set('pageBoxes', [])
  meta.set('epoch', asNumber(meta.get('epoch'), 0) + 1)
}

export function writeWorksheet(doc: Y.Doc, name: string, bytes: Uint8Array) {
  const copy = new Uint8Array(bytes)
  doc.transact(() => {
    const worksheet = getWorksheet(doc)
    worksheet.set('name', name)
    worksheet.set('bytes', copy)
  }, META_ORIGIN)
}

export function clearSessionWork(doc: Y.Doc) {
  doc.transact(() => {
    const strokes = getStrokes(doc)
    if (strokes.length > 0) strokes.delete(0, strokes.length)
    const worksheet = getWorksheet(doc)
    worksheet.delete('name')
    worksheet.delete('bytes')
    worksheet.delete('key')
    worksheet.delete('hash')
    resetPage(getMeta(doc))
  }, META_ORIGIN)
}

export function writeWorksheetAsset(doc: Y.Doc, name: string, key: string, hash: string) {
  doc.transact(() => {
    writeAssetFields(getWorksheet(doc), name, key, hash)
  }, META_ORIGIN)
}

export function replaceWorksheetAsset(doc: Y.Doc, name: string, key: string, hash: string) {
  doc.transact(() => {
    const strokes = getStrokes(doc)
    if (strokes.length > 0) strokes.delete(0, strokes.length)
    writeAssetFields(getWorksheet(doc), name, key, hash)
    resetPage(getMeta(doc))
  }, META_ORIGIN)
}

export function replaceWorksheet(doc: Y.Doc, name: string, bytes: Uint8Array) {
  const copy = new Uint8Array(bytes)
  doc.transact(() => {
    const strokes = getStrokes(doc)
    if (strokes.length > 0) strokes.delete(0, strokes.length)
    const worksheet = getWorksheet(doc)
    worksheet.set('name', name)
    worksheet.set('bytes', copy)
    resetPage(getMeta(doc))
  }, META_ORIGIN)
}

export function writePageLayout(doc: Y.Doc, boxes: PageBox[]) {
  if (boxes.length === 0) return
  const meta = getMeta(doc)
  const current = readMeta(doc)
  const count = boxes.length
  const page = Math.min(current.page, count)
  if (boxesMatch(current.pageBoxes, boxes) && current.pageCount === count && current.page === page) return
  doc.transact(() => {
    meta.set('pageBoxes', boxes)
    meta.set('pageCount', count)
    if (asNumber(meta.get('page'), 1) > count) meta.set('page', count)
  }, META_ORIGIN)
}

export function ensureMeta(doc: Y.Doc) {
  const meta = getMeta(doc)
  if (meta.has('page') && meta.has('pageCount') && meta.has('width') && meta.has('height') && meta.has('title')) {
    return
  }
  doc.transact(() => {
    if (!meta.has('title')) meta.set('title', 'Exercise')
    if (!meta.has('page')) meta.set('page', 1)
    if (!meta.has('pageCount')) meta.set('pageCount', 1)
    if (!meta.has('width')) meta.set('width', WORLD_WIDTH)
    if (!meta.has('height')) meta.set('height', WORLD_HEIGHT)
  }, META_ORIGIN)
}

export function writeMeta(doc: Y.Doc, key: 'page' | 'pageCount' | 'title', value: number | string) {
  doc.transact(() => {
    getMeta(doc).set(key, value)
  }, META_ORIGIN)
}

export function readStroke(map: Y.Map<unknown>): Stroke | null {
  const id = map.get('id')
  const userId = map.get('userId')
  const role = map.get('role')
  const tool = map.get('tool')
  const color = map.get('color')
  const baseSize = map.get('baseSize')
  const createdAt = map.get('createdAt')
  const page = map.get('page')
  const points = map.get('points')
  if (
    typeof id !== 'string' ||
    typeof userId !== 'string' ||
    !isRole(role) ||
    !isTool(tool) ||
    typeof color !== 'string' ||
    typeof baseSize !== 'number' ||
    typeof createdAt !== 'number' ||
    typeof page !== 'number' ||
    !Array.isArray(points)
  ) {
    return null
  }
  return {
    id,
    userId,
    role,
    tool,
    color,
    baseSize,
    page,
    createdAt,
    points: points.filter(isPoint),
    isDeleted: map.get('isDeleted') === true,
  }
}

export function readStrokes(strokes: Y.Array<Y.Map<unknown>>): Stroke[] {
  const result: Stroke[] = []
  strokes.forEach((map) => {
    const stroke = readStroke(map)
    if (stroke) result.push(stroke)
  })
  return result
}

function findStroke(strokes: Y.Array<Y.Map<unknown>>, id: string): Y.Map<unknown> | null {
  let found: Y.Map<unknown> | null = null
  strokes.forEach((map) => {
    if (map.get('id') === id) found = map
  })
  return found
}

export function commitStroke(doc: Y.Doc, stroke: Stroke) {
  const strokes = getStrokes(doc)
  doc.transact(() => {
    const map = new Y.Map<unknown>()
    strokes.push([map])
    map.set('id', stroke.id)
    map.set('userId', stroke.userId)
    map.set('role', stroke.role)
    map.set('tool', stroke.tool)
    map.set('color', stroke.color)
    map.set('baseSize', stroke.baseSize)
    map.set('page', stroke.page)
    map.set('points', stroke.points)
    map.set('createdAt', stroke.createdAt)
    map.set('isDeleted', stroke.isDeleted === true)
  }, doc.clientID)
}

export function setStrokeDeleted(doc: Y.Doc, id: string, isDeleted: boolean) {
  const target = findStroke(getStrokes(doc), id)
  if (!target || target.get('isDeleted') === isDeleted) return
  doc.transact(() => {
    target.set('isDeleted', isDeleted)
  }, doc.clientID)
}
