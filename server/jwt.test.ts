import { describe, expect, it } from 'vitest'
import { grantMatches, signGrant, signRoomToken, verifyRoomToken } from './jwt.ts'

describe('room jwt', () => {
  it('round-trips a room-scoped token and rejects another room', async () => {
    const token = await signRoomToken('secret', {
      sub: 'ada',
      role: 'student',
      name: 'Ada',
      roomId: 'session:demo:exercise:1',
      expiresInSec: 60,
    })
    const claims = await verifyRoomToken('secret', token, 'session:demo:exercise:1')
    expect(claims?.sub).toBe('ada')
    expect(claims?.role).toBe('student')
    expect(await verifyRoomToken('secret', token, 'session:other:exercise:1')).toBeNull()
    expect(await verifyRoomToken('other', token, 'session:demo:exercise:1')).toBeNull()
  })

  it('accepts a matching asset grant and rejects a tampered one', async () => {
    const grant = await signGrant('secret', 'GET\nworksheets/session:demo:exercise:1/abc.pdf\n100')
    expect(await grantMatches('secret', 'GET\nworksheets/session:demo:exercise:1/abc.pdf\n100', grant)).toBe(true)
    expect(await grantMatches('secret', 'GET\nworksheets/session:demo:exercise:1/other.pdf\n100', grant)).toBe(false)
  })
})
