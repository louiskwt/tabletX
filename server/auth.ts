import type { RoomClaims } from './jwt.ts'
import { verifyRoomToken } from './jwt.ts'

export interface AuthConfig {
  jwtSecret: string
  devToken: string | null
}

export function authConfigFromEnv(env: {
  JWT_SECRET?: string
  TABLETX_JWT_SECRET?: string
  TABLETX_TOKEN?: string
  TABLETX_ALLOW_DEV_TOKEN?: string
}): AuthConfig {
  const allowDev = env.TABLETX_ALLOW_DEV_TOKEN !== '0'
  return {
    jwtSecret: env.JWT_SECRET || env.TABLETX_JWT_SECRET || 'tabletx-dev-jwt',
    devToken: allowDev ? (env.TABLETX_TOKEN ?? 'dev') : null,
  }
}

export async function resolveClaims(
  config: AuthConfig,
  token: string,
  roomId: string,
  query: { userId?: string | null; role?: string | null; name?: string | null },
): Promise<RoomClaims | null> {
  const verified = await verifyRoomToken(config.jwtSecret, token, roomId)
  if (verified) return verified
  if (!config.devToken || token !== config.devToken) return null
  const role = query.role === 'tutor' ? 'tutor' : 'student'
  const userId = query.userId?.trim() || 'dev-user'
  const name = query.name?.trim() || (role === 'tutor' ? 'Tutor' : 'Student')
  return {
    sub: userId,
    role,
    name,
    roomId,
    exp: Math.floor(Date.now() / 1000) + 60 * 60,
    jti: 'dev',
  }
}

export function originAllowed(origin: string | null, allowed: string | undefined): boolean {
  if (!allowed?.trim()) return true
  if (!origin) return true
  return allowed.split(',').some((entry) => entry.trim() === origin)
}

export function bearer(header: string | null): string {
  if (!header) return ''
  const match = /^Bearer\s+(.+)$/i.exec(header.trim())
  return match?.[1]?.trim() ?? ''
}
