import { roomName } from './room.ts'

export function httpOrigin(serverUrl: string): string {
  const url = new URL(serverUrl)
  url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:'
  url.pathname = ''
  url.search = ''
  url.hash = ''
  return url.origin
}

export async function mintRoomToken(
  serverUrl: string,
  token: string,
  sessionId: string,
  exerciseId: string,
  user: { id: string; role: string; name: string },
): Promise<string> {
  try {
    const url = new URL(`${httpOrigin(serverUrl)}/v1/sessions/${encodeURIComponent(sessionId)}/token`)
    url.searchParams.set('exercise', exerciseId)
    const response = await fetch(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ role: user.role, userId: user.id, name: user.name }),
    })
    if (!response.ok) return token
    const payload = (await response.json()) as { token?: string }
    return payload.token || token
  } catch {
    return token
  }
}

export interface StoredAsset {
  key: string
  hash: string
  name: string
}

function assetUrl(serverUrl: string, sessionId: string, exerciseId: string, key?: string): string {
  const url = new URL(`${httpOrigin(serverUrl)}/v1/sessions/${encodeURIComponent(sessionId)}/assets`)
  url.searchParams.set('exercise', exerciseId)
  if (key) url.searchParams.set('key', key)
  return url.toString()
}

export async function uploadWorksheetAsset(
  serverUrl: string,
  token: string,
  sessionId: string,
  exerciseId: string,
  name: string,
  bytes: Uint8Array,
): Promise<StoredAsset | null> {
  try {
    const response = await fetch(assetUrl(serverUrl, sessionId, exerciseId), {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/pdf',
        'x-worksheet-name': encodeURIComponent(name),
      },
      body: bytes.slice().buffer,
    })
    if (!response.ok) return null
    const payload = (await response.json()) as StoredAsset
    if (!payload.key || !payload.hash) return null
    return payload
  } catch {
    return null
  }
}

async function signedDownloadUrl(
  serverUrl: string,
  token: string,
  sessionId: string,
  exerciseId: string,
  key: string,
): Promise<string | null> {
  const url = new URL(assetUrl(serverUrl, sessionId, exerciseId))
  url.pathname = `${url.pathname}/sign`
  const response = await fetch(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ key }),
  })
  if (!response.ok) return null
  const payload = (await response.json()) as { url?: string }
  return payload.url ?? null
}

export async function downloadWorksheetAsset(
  serverUrl: string,
  token: string,
  sessionId: string,
  exerciseId: string,
  key: string,
): Promise<Uint8Array | null> {
  try {
    const signed = await signedDownloadUrl(serverUrl, token, sessionId, exerciseId, key)
    const response = await fetch(signed ?? assetUrl(serverUrl, sessionId, exerciseId, key), {
      headers: signed ? undefined : { authorization: `Bearer ${token}` },
    })
    if (!response.ok) return null
    return new Uint8Array(await response.arrayBuffer())
  } catch {
    return null
  }
}

export function assetRoom(sessionId: string, exerciseId: string): string {
  return roomName(sessionId, exerciseId)
}
