export interface Checkpoint {
  roomId: string
  versionSeq: number
  snapshotKey: string
  byteSize: number
  updatedAt: string
}
