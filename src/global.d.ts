export interface TabletXTestApi {
  disconnect: () => void
  connect: () => void
  status: string
  visibleStrokeCount: number
}

declare global {
  interface Window {
    __tabletx?: TabletXTestApi
  }
}

export {}
