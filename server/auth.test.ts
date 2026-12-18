import { describe, expect, it } from 'vitest'
import { originAllowed } from './auth.ts'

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
