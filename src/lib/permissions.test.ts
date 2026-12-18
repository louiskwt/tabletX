import { describe, expect, it } from 'vitest'
import { canChangePage, canEraseStroke } from './permissions.ts'

const student = { userId: 'ada', role: 'student' as const, allowEditStudentInk: false }
const tutor = { userId: 'lee', role: 'tutor' as const, allowEditStudentInk: false }
const tutorEditing = { ...tutor, allowEditStudentInk: true }
const studentInk = { userId: 'ada', role: 'student' as const }
const tutorInk = { userId: 'lee', role: 'tutor' as const }
const otherTutorInk = { userId: 'sam', role: 'tutor' as const }

describe('permissions', () => {
  it('lets a student erase only their own ink', () => {
    expect(canEraseStroke(student, studentInk)).toBe(true)
    expect(canEraseStroke(student, tutorInk)).toBe(false)
  })

  it('lets a tutor erase tutor ink, and student ink only when allowed', () => {
    expect(canEraseStroke(tutor, tutorInk)).toBe(true)
    expect(canEraseStroke(tutor, otherTutorInk)).toBe(true)
    expect(canEraseStroke(tutor, studentInk)).toBe(false)
    expect(canEraseStroke(tutorEditing, studentInk)).toBe(true)
  })

  it('lets either role change the page', () => {
    expect(canChangePage('tutor')).toBe(true)
    expect(canChangePage('student')).toBe(true)
  })
})
