/** Keep identical to `ROOM_PATTERN` in `src/lib/room.ts`. */
export const ROOM_PATTERN = /^session:[A-Za-z0-9_-]+:exercise:[A-Za-z0-9_-]+$/

export function isRoomName(value: string): boolean {
  return ROOM_PATTERN.test(value)
}
