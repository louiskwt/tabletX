import type { RoomClaims } from './jwt.ts'
import { verifyRoomToken } from './jwt.ts'

const DEV_JWT_SECRET = 'tabletx-dev-jwt'
const DEV_BOOTSTRAP = 'dev'

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024

export interface AuthConfig {
  jwtSecret: string
  devToken: string | null
  bootstrap: string | null
  publicMint: boolean
}

export function authConfigFromEnv(env: {
  JWT_SECRET?: string
  TABLETX_JWT_SECRET?: string
  TABLETX_TOKEN?: string
  TABLETX_ALLOW_DEV_TOKEN?: string
  TABLETX_PUBLIC_MINT?: string
}): AuthConfig {
  const allowDev = env.TABLETX_ALLOW_DEV_TOKEN !== '0'
  const explicitSecret = env.JWT_SECRET || env.TABLETX_JWT_SECRET || ''
  const configured = env.TABLETX_TOKEN?.trim() ?? ''
  const bootstrap = allowDev
    ? configured || DEV_BOOTSTRAP
    : configured && configured !== DEV_BOOTSTRAP
      ? configured
      : null
  return {
    jwtSecret: explicitSecret || (allowDev ? DEV_JWT_SECRET : ''),
    devToken: allowDev ? bootstrap : null,
    bootstrap,
    publicMint: env.TABLETX_PUBLIC_MINT === '1',
  }
}

export function mintAllowed(config: AuthConfig, presented: string): boolean {
  if (!config.jwtSecret) return false
  if (config.publicMint) return true
  return Boolean(config.bootstrap && presented === config.bootstrap)
}

export async function resolveClaims(
  config: AuthConfig,
  token: string,
  roomId: string,
  query: { userId?: string | null; role?: string | null; name?: string | null },
): Promise<RoomClaims | null> {
  if (!config.jwtSecret) return null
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
