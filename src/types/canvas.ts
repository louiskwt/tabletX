export type ToolType = 'pen' | 'highlighter' | 'eraser'

export type Role = 'student' | 'tutor'

export interface StrokePoint {
  x: number
  y: number
  pressure: number
  t: number
}

export interface Stroke {
  id: string
  userId: string
  role: Role
  tool: ToolType
  color: string
  baseSize: number
  points: StrokePoint[]
  createdAt: number
  page: number
  isDeleted?: boolean
}

/** Live ink. Id and timestamp are assigned when the pen lifts. */
export type ActiveStroke = Omit<Stroke, 'id' | 'createdAt'>

export interface WorksheetBackground {
  pdfUrl?: string
  imageUrl?: string
  width: number
  height: number
}

export interface AwarenessViewport {
  scale: number
  offsetX: number
  offsetY: number
}

export interface UserAwarenessState {
  user: {
    id: string
    name: string
    role: Role
    color: string
  }
  cursor: { x: number; y: number } | null
  activeStroke: ActiveStroke | null
  viewport?: AwarenessViewport
}

export interface PeerPresence {
  clientId: number
  state: UserAwarenessState
}

export const WORLD_WIDTH = 1000
export const WORLD_HEIGHT = 1414
export const DEFAULT_TOKEN = 'dev'

export const ROLE_COLOR: Record<Role, string> = {
  student: '#1e293b',
  tutor: '#dc2626',
}
