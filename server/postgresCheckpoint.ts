import type { Checkpoint } from './checkpoint.ts'

export async function upsertPostgresCheckpoint(connectionString: string, row: Checkpoint): Promise<void> {
  const postgres = (await import('postgres')).default
  const sql = postgres(connectionString, { max: 1, idle_timeout: 5 })
  try {
    await sql`
      INSERT INTO room_checkpoints (room_id, version_seq, snapshot_key, byte_size, updated_at)
      VALUES (${row.roomId}, ${row.versionSeq}, ${row.snapshotKey}, ${row.byteSize}, ${row.updatedAt})
      ON CONFLICT (room_id) DO UPDATE SET
        version_seq = EXCLUDED.version_seq,
        snapshot_key = EXCLUDED.snapshot_key,
        byte_size = EXCLUDED.byte_size,
        updated_at = EXCLUDED.updated_at
    `
  } finally {
    await sql.end({ timeout: 1 })
  }
}

export async function insertPostgresEvent(
  connectionString: string,
  roomId: string,
  kind: string,
  actor: string | null,
): Promise<void> {
  const postgres = (await import('postgres')).default
  const sql = postgres(connectionString, { max: 1, idle_timeout: 5 })
  try {
    await sql`
      INSERT INTO room_events (room_id, kind, actor)
      VALUES (${roomId}, ${kind}, ${actor})
    `
  } finally {
    await sql.end({ timeout: 1 })
  }
}
