import { create } from 'zustand'
import { z } from 'zod'
import { failure, request } from '../lib/http'
import { onSessionReset } from '../lib/session'
import { useAuthStore } from './authStore'

export type ConversationKind = 'channel' | 'dm'

const countsSchema = z.object({
  channels: z.record(z.string(), z.number().int().nonnegative()),
  dms: z.record(z.string(), z.number().int().nonnegative()),
})

interface UnreadState {
  channels: Record<string, number>
  dms: Record<string, number>
  error: string | null
  refresh: () => Promise<void>
  /** Only call when the newest message is actually on screen. */
  markRead: (kind: ConversationKind, id: string, messageId: string, sequence: string) => Promise<void>
}

let generation = 0
let latestRequest = 0
const acknowledged = new Map<string, bigint>()

export const useUnreadStore = create<UnreadState>((set) => ({
  channels: {},
  dms: {},
  error: null,

  refresh: async () => {
    const token = useAuthStore.getState().token
    if (!token) return
    const current = generation
    const requestId = ++latestRequest
    try {
      const data = countsSchema.parse(await request('/unread', token))
      if (current === generation && requestId === latestRequest) set({ ...data, error: null })
    } catch (error) {
      if (current === generation && requestId === latestRequest) set({ error: failure(error, 'Unread counts could not be synced.') })
    }
  },

  markRead: async (kind, id, messageId, sequence) => {
    const token = useAuthStore.getState().token
    const key = kind + ':' + id
    const position = BigInt(sequence)
    if (!token || (acknowledged.get(key) ?? 0n) >= position) return
    const current = generation
    acknowledged.set(key, position)
    // Clear the badge right away; the server confirms through unread:changed.
    set((state) => (kind === 'channel' ? { channels: { ...state.channels, [id]: 0 } } : { dms: { ...state.dms, [id]: 0 } }))
    try {
      await request('/unread/' + kind + '/' + id, token, { method: 'PUT', body: { messageId } })
    } catch (error) {
      if (current !== generation) return
      if (acknowledged.get(key) === position) acknowledged.delete(key)
      set({ error: failure(error, 'Your read position could not be saved.') })
    }
  },
}))

onSessionReset(() => {
  ++generation
  acknowledged.clear()
  useUnreadStore.setState({ channels: {}, dms: {}, error: null })
})
