export interface DrawPolicyInput {
  pointerType: string
  button: number
  pencilOnly: boolean
  penIsDown: boolean
  touchCount: number
}

/** Touch draws only when pencil-only is off, no pen is down, and a second finger has not started a pinch. */
export function canDrawWithPointer(input: DrawPolicyInput): boolean {
  if (input.pointerType === 'pen') return true
  if (input.pointerType === 'mouse') return input.button === 0
  if (input.pointerType === 'touch') {
    if (input.pencilOnly || input.penIsDown) return false
    return input.touchCount < 2
  }
  return false
}

export function shouldPanZoom(input: { touchCount: number; penIsDown: boolean }): boolean {
  return input.touchCount >= 2 && !input.penIsDown
}
