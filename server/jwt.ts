export interface RoomClaims {
  sub: string
  role: 'student' | 'tutor'
  name: string
  roomId: string
  exp: number
  jti: string
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

function base64UrlToBytes(value: string): Uint8Array {
  const padded = value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (value.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

export async function signGrant(secret: string, data: string): Promise<string> {
  return sign(secret, data)
}

export async function grantMatches(secret: string, data: string, signature: string): Promise<boolean> {
  const expected = await sign(secret, data)
  if (expected.length !== signature.length) return false
  let mismatch = 0
  for (let index = 0; index < expected.length; index += 1) {
    mismatch |= expected.charCodeAt(index) ^ signature.charCodeAt(index)
  }
  return mismatch === 0
}

async function sign(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(data))
  return bytesToBase64Url(new Uint8Array(signature))
}

function isRole(value: unknown): value is RoomClaims['role'] {
  return value === 'student' || value === 'tutor'
}

export async function signRoomToken(
  secret: string,
  claims: Omit<RoomClaims, 'exp' | 'jti'> & { expiresInSec?: number },
): Promise<string> {
  const header = bytesToBase64Url(encoder.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })))
  const body: RoomClaims = {
    sub: claims.sub,
    role: claims.role,
    name: claims.name,
    roomId: claims.roomId,
    exp: Math.floor(Date.now() / 1000) + (claims.expiresInSec ?? 60 * 60),
    jti: crypto.randomUUID(),
  }
  const payload = bytesToBase64Url(encoder.encode(JSON.stringify(body)))
  const signature = await sign(secret, `${header}.${payload}`)
  return `${header}.${payload}.${signature}`
}

export async function verifyRoomToken(secret: string, token: string, roomId: string): Promise<RoomClaims | null> {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const [header, payload, signature] = parts
  if (!header || !payload || !signature) return null
  const expected = await sign(secret, `${header}.${payload}`)
  if (expected.length !== signature.length) return null
  let mismatch = 0
  for (let index = 0; index < expected.length; index += 1) mismatch |= expected.charCodeAt(index) ^ signature.charCodeAt(index)
  if (mismatch !== 0) return null
  try {
    const parsed = JSON.parse(decoder.decode(base64UrlToBytes(payload))) as Partial<RoomClaims>
    if (!isRole(parsed.role) || typeof parsed.sub !== 'string' || typeof parsed.name !== 'string') return null
    if (parsed.roomId !== roomId || typeof parsed.exp !== 'number' || typeof parsed.jti !== 'string') return null
    if (parsed.exp * 1000 <= Date.now()) return null
    return {
      sub: parsed.sub,
      role: parsed.role,
      name: parsed.name,
      roomId: parsed.roomId,
      exp: parsed.exp,
      jti: parsed.jti,
    }
  } catch {
    return null
  }
}
