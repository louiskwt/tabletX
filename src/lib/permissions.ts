import type { Role } from '../types/canvas.ts'

export interface Actor {
  userId: string
  role: Role
  allowEditStudentInk: boolean
}

export interface StrokeOwner {
  userId: string
  role: Role
}

export function canEraseStroke(actor: Actor, stroke: StrokeOwner): boolean {
  if (actor.role === 'student') return stroke.userId === actor.userId
  if (stroke.userId === actor.userId || stroke.role === 'tutor') return true
  return actor.allowEditStudentInk
}

export function canChangePage(role: Role): boolean {
  return role === 'student' || role === 'tutor'
}
