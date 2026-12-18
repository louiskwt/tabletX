import * as encoding from 'lib0/encoding'
import * as awarenessProtocol from 'y-protocols/awareness'
import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { MESSAGE_AWARENESS, RoomEngine } from './engine.ts'
import type { RoomClaims } from './jwt.ts'

const claims: RoomClaims = {
  sub: 'ada',
  role: 'student',
  name: 'Ada',
  roomId: 'session:demo:exercise:1',
  exp: 0,
  jti: 'x',
}

describe('room engine', () => {
  it('fans a document update out to peers and scrubs awareness identity', () => {
    const engine = new RoomEngine()
    const sent: Uint8Array[] = []
    engine.onBroadcast((message) => sent.push(message))
    engine.join('ada', claims)
    engine.doc.getMap('meta').set('title', 'Exercise')
    expect(sent.length).toBeGreaterThan(0)

    const local = new awarenessProtocol.Awareness(new Y.Doc())
    local.setLocalState({ user: { id: 'spoof', role: 'tutor', name: 'Spoof' }, cursor: null })
    const update = awarenessProtocol.encodeAwarenessUpdate(local, [local.clientID])
    const encoder = encoding.createEncoder()
    encoding.writeVarUint(encoder, MESSAGE_AWARENESS)
    encoding.writeVarUint8Array(encoder, update)
    engine.handle('ada', encoding.toUint8Array(encoder))
    const state = engine.awareness.getStates().get(local.clientID) as { user: { id: string; role: string; name: string } }
    expect(state.user).toMatchObject({ id: 'ada', role: 'student', name: 'Ada' })
  })
})
