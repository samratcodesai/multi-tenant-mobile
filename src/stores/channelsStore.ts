import { create } from 'zustand'
import { z } from 'zod'
import { failure, request } from '../lib/http'
import type { Result } from '../lib/http'
import { getSocket } from '../lib/socket'
import { onSessionReset } from '../lib/session'
import { useAuthStore } from './authStore'

const channelSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z
    .string()
    .nullable()
    .optional()
    .transform((value) => value ?? ''),
  orgId: z.string(),
})
export type Channel = z.infer<typeof channelSchema>

interface ChannelsState {
  channels: Channel[]
  loading: boolean
  error: string | null
  fetchChannels: () => Promise<void>
  addChannel: (value: unknown) => void
  createChannel: (name: string) => Promise<Result & { channel?: Channel }>
  joinAll: () => void
}

let generation = 0

export const useChannelsStore = create<ChannelsState>((set, get) => ({
  channels: [],
  loading: false,
  error: null,

  fetchChannels: async () => {
    const token = useAuthStore.getState().token
    if (!token) return
    const current = ++generation
    set({ loading: true, error: null })
    try {
      const channels = z.array(channelSchema).parse(await request('/channels', token))
      if (current !== generation) return
      set({ channels, loading: false })
      get().joinAll()
    } catch (error) {
      if (current === generation) set({ loading: false, error: failure(error, 'The server returned an invalid channel list.') })
    }
  },

  // Joining every channel room (not only the open one) is what keeps unread badges live.
  joinAll: () => {
    const token = useAuthStore.getState().token
    if (!token) return
    const socket = getSocket(token)
    get().channels.forEach((channel) => socket.emit('join:channel', channel.id))
  },

  addChannel: (value) => {
    const parsed = channelSchema.safeParse(value)
    if (!parsed.success) return
    const token = useAuthStore.getState().token
    set((state) =>
      state.channels.some((channel) => channel.id === parsed.data.id) ? state : { channels: [...state.channels, parsed.data] },
    )
    if (token) getSocket(token).emit('join:channel', parsed.data.id)
  },

  createChannel: async (name) => {
    const token = useAuthStore.getState().token
    if (!token) return { ok: false, message: 'Sign in again.' }
    try {
      const channel = channelSchema.parse(await request('/channels', token, { method: 'POST', body: { name: name.trim() } }))
      get().addChannel(channel)
      return { ok: true, channel }
    } catch (error) {
      return { ok: false, message: failure(error) }
    }
  },
}))

onSessionReset(() => {
  ++generation
  useChannelsStore.setState({ channels: [], loading: false, error: null })
})
