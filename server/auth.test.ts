import { describe, expect, it } from 'vitest'
import { authConfigFromEnv, mintAllowed, originAllowed } from './auth.ts'

describe('origin allowlist', () => {
  it('allows every origin until an allowlist is configured', () => {
    expect(originAllowed('https://evil.example', undefined)).toBe(true)
    expect(originAllowed(null, undefined)).toBe(true)
  })

  it('matches a configured origin and still allows non-browser clients', () => {
    expect(originAllowed('https://lesson.example', 'https://lesson.example')).toBe(true)
    expect(originAllowed('https://evil.example', 'https://lesson.example, http://localhost:5173')).toBe(false)
    expect(originAllowed('http://localhost:5173', 'https://lesson.example, http://localhost:5173')).toBe(true)
    expect(originAllowed(null, 'https://lesson.example')).toBe(true)
  })
})

describe('room mint', () => {
  it('accepts the dev bootstrap while dev tokens are allowed', () => {
    const config = authConfigFromEnv({})
    expect(mintAllowed(config, 'dev')).toBe(true)
    expect(config.jwtSecret).toBe('tabletx-dev-jwt')
  })

  it('refuses the public dev bootstrap once dev tokens are disabled', () => {
    const config = authConfigFromEnv({
      TABLETX_ALLOW_DEV_TOKEN: '0',
      TABLETX_TOKEN: 'dev',
      JWT_SECRET: 'production-secret',
    })
    expect(mintAllowed(config, 'dev')).toBe(false)
    expect(config.devToken).toBeNull()
  })

  it('requires an explicit signing secret when dev tokens are disabled', () => {
    const config = authConfigFromEnv({
      TABLETX_ALLOW_DEV_TOKEN: '0',
      TABLETX_TOKEN: 'room-bootstrap-secret',
    })
    expect(config.jwtSecret).toBe('')
    expect(mintAllowed(config, 'room-bootstrap-secret')).toBe(false)
  })

  it('mints only for the configured bootstrap when dev tokens are disabled', () => {
    const config = authConfigFromEnv({
      TABLETX_ALLOW_DEV_TOKEN: '0',
      TABLETX_TOKEN: 'room-bootstrap-secret',
      JWT_SECRET: 'production-secret',
    })
    expect(mintAllowed(config, 'room-bootstrap-secret')).toBe(true)
    expect(mintAllowed(config, 'dev')).toBe(false)
  })

  it('mints a room token without the bootstrap when public mint is on', () => {
    const config = authConfigFromEnv({
      TABLETX_ALLOW_DEV_TOKEN: '0',
      TABLETX_PUBLIC_MINT: '1',
      JWT_SECRET: 'production-secret',
    })
    expect(config.publicMint).toBe(true)
    expect(mintAllowed(config, '')).toBe(true)
    expect(mintAllowed(config, 'dev')).toBe(true)
    expect(config.devToken).toBeNull()
  })

  it('refuses public mint when the signing secret is missing', () => {
    const config = authConfigFromEnv({
      TABLETX_ALLOW_DEV_TOKEN: '0',
      TABLETX_PUBLIC_MINT: '1',
    })
    expect(config.jwtSecret).toBe('')
    expect(mintAllowed(config, '')).toBe(false)
    expect(mintAllowed(config, 'dev')).toBe(false)
  })
})
