import { io, Socket } from 'socket.io-client'
import { API_URL } from '../config'

let socket: Socket | null = null
let socketToken: string | null = null

// One live connection per token, so a new sign-in never reuses the previous user's socket.
export function getSocket(token: string): Socket {
  if (socket && socketToken === token) return socket
  disconnectSocket()
  socketToken = token
  socket = io(API_URL, {
    auth: { token },
    transports: ['websocket'],
    reconnection: true,
    reconnectionDelay: 1000,
  })
  return socket
}

export function disconnectSocket() {
  socket?.disconnect()
  socket = null
  socketToken = null
}
