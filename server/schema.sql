CREATE TABLE IF NOT EXISTS room_checkpoints (
  room_id TEXT PRIMARY KEY,
  version_seq BIGINT NOT NULL,
  snapshot_key TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS room_events (
  id BIGSERIAL PRIMARY KEY,
  room_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  actor TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
