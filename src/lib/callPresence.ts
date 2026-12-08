export interface CallSocket {
  connected: boolean
  emit: (event: string, ...args: unknown[]) => unknown
  on: (event: string, listener: () => void) => unknown
  off: (event: string, listener: () => void) => unknown
}

/**
 * Tells the server this connection is in a meeting (shown as "In a call", and chat calls treat the person as busy)
 * until the returned function is called. The server drops the hold by itself 90 seconds after the last ping, so a
 * closed app or lost network never leaves anyone "In a call". Same protocol as the web app.
 */
export function holdCall(socket: CallSocket, meetingId: string, interval = 25_000) {
  const join = () => {
    if (socket.connected) socket.emit('call:join', { meetingId })
  }
  const ping = () => {
    if (!socket.connected) return
    // A hold the server no longer knows about (it lapsed, or the server restarted) is joined again.
    socket.emit('call:ping', { meetingId }, (response?: { ok?: boolean }) => {
      if (!response?.ok) join()
    })
  }

  join()
  const timer = setInterval(ping, interval)
  // The server only knows this connection once it has sent the first presence snapshot, so a reconnect joins again then.
  socket.on('presence:bulk', join)

  return () => {
    clearInterval(timer)
    socket.off('presence:bulk', join)
    if (socket.connected) socket.emit('call:leave', { meetingId })
  }
}
