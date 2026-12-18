/** Room ids are `session:{sessionId}:exercise:{exerciseId}`. */
export const ROOM_PATTERN = /^session:[A-Za-z0-9_-]+:exercise:[A-Za-z0-9_-]+$/

const ID_PATTERN = /^[A-Za-z0-9_-]+$/

export function sanitizeId(value: string | null | undefined, fallback: string): string {
  const trimmed = value?.trim() ?? ''
  if (ID_PATTERN.test(trimmed)) return trimmed
  return fallback
}

export function roomName(sessionId: string, exerciseId: string): string {
  return `session:${sanitizeId(sessionId, 'demo')}:exercise:${sanitizeId(exerciseId, '1')}`
}

export function isRoomName(value: string): boolean {
  return ROOM_PATTERN.test(value)
}

export function sessionIds(roomId: string): { sessionId: string; exerciseId: string } | null {
  if (!isRoomName(roomId)) return null
  const [, sessionId, , exerciseId] = roomId.split(':')
  if (!sessionId || !exerciseId) return null
  return { sessionId, exerciseId }
}
