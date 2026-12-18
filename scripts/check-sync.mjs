import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import WebSocket from 'ws'
import * as syncProtocol from 'y-protocols/sync'
import * as Y from 'yjs'

const base = process.argv[2] ?? 'ws://127.0.0.1:8787'
const bootstrap = process.env.TABLETX_TOKEN || 'dev'
const room = `session:pilot${Date.now().toString(36)}:exercise:1`

function sendStep1(socket, doc) {
  const encoder = encoding.createEncoder()
  encoding.writeVarUint(encoder, 0)
  syncProtocol.writeSyncStep1(encoder, doc)
  socket.send(encoding.toUint8Array(encoder).slice())
}

async function roomToken(role, userId) {
  const httpBase = base.replace(/^ws/, 'http')
  const sessionId = room.split(':')[1]
  const response = await fetch(`${httpBase}/v1/sessions/${sessionId}/token?exercise=1`, {
    method: 'POST',
    headers: { authorization: `Bearer ${bootstrap}`, 'content-type': 'application/json' },
    body: JSON.stringify({ role, userId, name: userId }),
  })
  if (!response.ok) return 'dev'
  const payload = await response.json()
  return payload.token || 'dev'
}

function connect(role, userId, doc, token) {
  const url = new URL(`${base}/${room}`)
  url.searchParams.set('token', token)
  url.searchParams.set('userId', userId)
  url.searchParams.set('role', role)
  url.searchParams.set('name', userId)
  const socket = new WebSocket(url)
  socket.binaryType = 'arraybuffer'
  pump(socket, doc)
  return new Promise((resolve, reject) => {
    socket.once('open', () => {
      sendStep1(socket, doc)
      resolve(socket)
    })
    socket.once('error', reject)
  })
}

function untilClosed(socket) {
  return new Promise((resolve) => {
    socket.once('close', resolve)
    socket.close()
  })
}

function sendUpdate(socket, doc) {
  const update = Y.encodeStateAsUpdate(doc)
  const encoder = encoding.createEncoder()
  encoding.writeVarUint(encoder, 0)
  syncProtocol.writeUpdate(encoder, update)
  const payload = encoding.toUint8Array(encoder)
  socket.send(payload.slice())
}

function pump(socket, doc) {
  socket.on('message', (data) => {
    const bytes = new Uint8Array(data)
    const decoder = decoding.createDecoder(bytes)
    if (decoding.readVarUint(decoder) !== 0) return
    const encoder = encoding.createEncoder()
    encoding.writeVarUint(encoder, 0)
    syncProtocol.readSyncMessage(decoder, encoder, doc, null)
    if (encoding.length(encoder) > 1) socket.send(encoding.toUint8Array(encoder).slice())
  })
}

const tutorDoc = new Y.Doc()
const studentDoc = new Y.Doc()
const tutor = await connect('tutor', 'tutor1', tutorDoc, await roomToken('tutor', 'tutor1'))
const student = await connect('student', 'student1', studentDoc, await roomToken('student', 'student1'))
await new Promise((resolve) => setTimeout(resolve, 200))
tutorDoc.getMap('meta').set('title', 'pilot')
sendUpdate(tutor, tutorDoc)
await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('peer did not apply the update')), 5000)
  const check = () => {
    if (studentDoc.getMap('meta').get('title') === 'pilot') {
      clearTimeout(timer)
      resolve(undefined)
    }
  }
  student.on('message', check)
  check()
})
await Promise.all([untilClosed(tutor), untilClosed(student)])
const rejoinedDoc = new Y.Doc()
const again = await connect('student', 'student1', rejoinedDoc, await roomToken('student', 'student1'))
await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('reconnect did not hydrate')), 5000)
  const check = () => {
    if (rejoinedDoc.getMap('meta').get('title') === 'pilot') {
      clearTimeout(timer)
      resolve(undefined)
    }
  }
  again.on('message', check)
  check()
})
await untilClosed(again)
const sessionId = room.split(':')[1]
const httpBase = base.replace(/^ws/, 'http')
const metaToken = await roomToken('student', 'student1')
let snapshotVersion = 0
for (let attempt = 0; attempt < 20 && snapshotVersion < 1; attempt += 1) {
  const meta = await fetch(`${httpBase}/v1/sessions/${sessionId}/state-meta?exercise=1`, {
    headers: { authorization: `Bearer ${metaToken}` },
  })
  const body = await meta.json()
  snapshotVersion = body.snapshotVersion ?? 0
  if (snapshotVersion < 1) await new Promise((resolve) => setTimeout(resolve, 200))
}
if (snapshotVersion < 1) throw new Error('snapshot was not written')
console.log(JSON.stringify({ fanout: true, reconnected: true, snapshotVersion }))
