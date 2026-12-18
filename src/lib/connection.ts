export type SocketStatus = 'connecting' | 'connected' | 'disconnected'

export type ConnectionLabel = 'connecting' | 'live' | 'syncing' | 'offline'

export function connectionLabel(status: SocketStatus, synced: boolean): ConnectionLabel {
  if (status === 'disconnected') return 'offline'
  if (status === 'connecting') return 'connecting'
  return synced ? 'live' : 'syncing'
}
