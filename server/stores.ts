import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Checkpoint } from './checkpoint.ts'

export type { Checkpoint }

export interface AssetRecord {
  key: string
  hash: string
  name: string
  byteSize: number
}

function safeName(roomId: string): string {
  return Buffer.from(roomId, 'utf8').toString('base64url')
}

export class LocalStore {
  private readonly root: string
  private readonly secret: string

  constructor(root: string, secret: string) {
    this.root = root
    this.secret = secret
  }

  private snapshotPath(roomId: string) {
    return join(this.root, 'snapshots', `${safeName(roomId)}.bin`)
  }

  private checkpointPath(roomId: string) {
    return join(this.root, 'checkpoints', `${safeName(roomId)}.json`)
  }

  private assetPath(key: string) {
    return join(this.root, 'assets', safeName(key))
  }

  private eventPath() {
    return join(this.root, 'events.jsonl')
  }

  async readSnapshot(roomId: string): Promise<Uint8Array | null> {
    try {
      return new Uint8Array(await readFile(this.snapshotPath(roomId)))
    } catch {
      return null
    }
  }

  async writeSnapshot(roomId: string, bytes: Uint8Array): Promise<Checkpoint> {
    const previous = await this.readCheckpoint(roomId)
    const row: Checkpoint = {
      roomId,
      versionSeq: (previous?.versionSeq ?? 0) + 1,
      snapshotKey: `snapshots/${roomId}/${(previous?.versionSeq ?? 0) + 1}.bin`,
      byteSize: bytes.byteLength,
      updatedAt: new Date().toISOString(),
    }
    await mkdir(join(this.root, 'snapshots'), { recursive: true })
    await mkdir(join(this.root, 'checkpoints'), { recursive: true })
    await writeFile(this.snapshotPath(roomId), bytes)
    await writeFile(this.checkpointPath(roomId), JSON.stringify(row))
    return row
  }

  async readCheckpoint(roomId: string): Promise<Checkpoint | null> {
    try {
      return JSON.parse(await readFile(this.checkpointPath(roomId), 'utf8')) as Checkpoint
    } catch {
      return null
    }
  }

  async putAsset(
    roomId: string,
    name: string,
    bytes: Uint8Array,
    folder: 'worksheets' | 'exports' = 'worksheets',
  ): Promise<AssetRecord> {
    const hash = createHash('sha256').update(bytes).digest('hex')
    const key =
      folder === 'exports' ? `exports/${roomId}/${Date.now()}-${hash}.pdf` : `worksheets/${roomId}/${hash}.pdf`
    await mkdir(join(this.root, 'assets'), { recursive: true })
    await writeFile(this.assetPath(key), bytes)
    await writeFile(`${this.assetPath(key)}.name`, name)
    return { key, hash, name, byteSize: bytes.byteLength }
  }

  async getAsset(key: string): Promise<Uint8Array | null> {
    try {
      return new Uint8Array(await readFile(this.assetPath(key)))
    } catch {
      return null
    }
  }

  sign(method: string, key: string, expiresAt: number): string {
    return createHmac('sha256', this.secret).update(`${method}\n${key}\n${expiresAt}`).digest('base64url')
  }

  signatureMatches(method: string, key: string, expiresAt: number, signature: string): boolean {
    const expected = this.sign(method, key, expiresAt)
    const left = Buffer.from(expected)
    const right = Buffer.from(signature)
    if (left.length !== right.length) return false
    return timingSafeEqual(left, right)
  }

  async log(roomId: string, kind: string, actor: string | null) {
    await mkdir(this.root, { recursive: true })
    const line = JSON.stringify({ roomId, kind, actor, createdAt: new Date().toISOString() })
    const previous = await readFile(this.eventPath(), 'utf8').catch(() => '')
    await writeFile(this.eventPath(), `${previous}${line}\n`)
  }
}
