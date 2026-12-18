import zlib from 'node:zlib'
import fs from 'node:fs'

function crc32(buffer) {
  let crc = ~0
  for (const byte of buffer) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1))
  }
  return ~crc >>> 0
}

function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}

function inRoundRect(x, y, left, top, right, bottom, radius) {
  if (x < left || y < top || x >= right || y >= bottom) return false
  const cx = x < left + radius ? left + radius : x >= right - radius ? right - radius : x
  const cy = y < top + radius ? top + radius : y >= bottom - radius ? bottom - radius : y
  return (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2
}

function pointLineDistance(px, py, ax, ay, bx, by) {
  const dx = bx - ax
  const dy = by - ay
  const lengthSquared = dx * dx + dy * dy
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

function png(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size)
  const margin = size * 0.08
  const radius = size * 0.18
  for (let y = 0; y < size; y += 1) {
    const row = y * (size * 4 + 1)
    raw[row] = 0
    for (let x = 0; x < size; x += 1) {
      const index = row + 1 + x * 4
      const inside = inRoundRect(x, y, margin, margin, size - margin, size - margin, radius)
      const nib = pointLineDistance(x / size, y / size, 0.3, 0.7, 0.72, 0.28) < 0.045
      if (!inside) {
        raw[index] = 0
        raw[index + 1] = 0
        raw[index + 2] = 0
        raw[index + 3] = 0
        continue
      }
      if (nib && x / size > 0.28 && x / size < 0.74) {
        raw[index] = 251
        raw[index + 1] = 247
        raw[index + 2] = 239
      } else {
        raw[index] = 28
        raw[index + 1] = 25
        raw[index + 2] = 23
      }
      raw[index + 3] = 255
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8
  header[9] = 6
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

for (const [name, size] of [
  ['public/apple-touch-icon.png', 180],
  ['public/pwa-192.png', 192],
  ['public/pwa-512.png', 512],
]) {
  fs.writeFileSync(name, png(size))
}
