import { describe, expect, it } from 'vitest'
import { isRoomName, roomName, sanitizeId } from './room.ts'
import { parseSessionSearch } from './sessionParams.ts'
import { connectionLabel } from './connection.ts'

describe('rooms and session urls', () => {
  it('builds the room name the server accepts', () => {
    expect(roomName('demo', '1')).toBe('session:demo:exercise:1')
    expect(isRoomName(roomName('demo', '1'))).toBe(true)
    expect(isRoomName('session:demo:exercise:1:extra')).toBe(false)
    expect(sanitizeId('not a room', 'demo')).toBe('demo')
  })

  it('reads role, worksheet, and socket settings from the query string', () => {
    const config = parseSessionSearch('?session=lab&exercise=2&role=tutor&name=Lee&user=lee&pdf=/sheet.pdf', {
      userId: 'fallback',
      serverUrl: 'ws://localhost:1234',
    })
    expect(config).toMatchObject({
      sessionId: 'lab',
      exerciseId: '2',
      role: 'tutor',
      name: 'Lee',
      userId: 'lee',
      pdfUrl: '/sheet.pdf',
      imageUrl: undefined,
      token: 'dev',
    })
  })

  it('names the connection the way the header shows it', () => {
    expect(connectionLabel('disconnected', false)).toBe('offline')
    expect(connectionLabel('connecting', false)).toBe('connecting')
    expect(connectionLabel('connected', false)).toBe('syncing')
    expect(connectionLabel('connected', true)).toBe('live')
  })
})
