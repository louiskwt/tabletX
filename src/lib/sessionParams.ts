import type { Role } from '../types/canvas.ts'
import { DEFAULT_TOKEN } from '../types/canvas.ts'
import { sanitizeId } from './room.ts'

export interface SessionConfig {
  sessionId: string
  exerciseId: string
  role: Role
  name: string
  userId: string
  serverUrl: string
  token: string
  pdfUrl?: string
  imageUrl?: string
}

export function defaultServerUrl(protocol: string, hostname: string): string {
  const configured = import.meta.env.VITE_SYNC_URL
  if (typeof configured === 'string' && configured.length > 0) return configured
  const wsProtocol = protocol === 'https:' ? 'wss:' : 'ws:'
  return `${wsProtocol}//${hostname}:1234`
}

export function parseSessionSearch(
  search: string,
  defaults: { userId: string; serverUrl: string },
): SessionConfig {
  const params = new URLSearchParams(search)
  const role: Role = params.get('role') === 'tutor' ? 'tutor' : 'student'
  const requestedName = params.get('name')?.trim()
  const pdfUrl = params.get('pdf')?.trim() || undefined
  const imageParam = params.get('image')?.trim()
  return {
    sessionId: sanitizeId(params.get('session'), 'demo'),
    exerciseId: sanitizeId(params.get('exercise'), '1'),
    role,
    name: requestedName || (role === 'tutor' ? 'Tutor' : 'Student'),
    userId: sanitizeId(params.get('user'), defaults.userId),
    serverUrl: params.get('ws')?.trim() || defaults.serverUrl,
    token: params.get('token')?.trim() || DEFAULT_TOKEN,
    pdfUrl,
    imageUrl: pdfUrl ? undefined : imageParam || '/worksheet.svg',
  }
}
