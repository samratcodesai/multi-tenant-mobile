import { create } from 'zustand'
import { z } from 'zod'
import { failure, query, request } from '../lib/http'
import type { Result } from '../lib/http'
import { sequenceSchema } from '../lib/schemas'
import { onSessionReset } from '../lib/session'
import { useAuthStore } from './authStore'

const itemSchema = z.object({
  id: z.string().uuid(),
  sequence: sequenceSchema,
  actorId: z.string(),
  actorName: z.string(),
  kind: z.enum(['dm', 'mention', 'meeting', 'task']),
  conversationId: z.string().min(1),
  conversationName: z.string(),
  messageId: z.string(),
  preview: z.string(),
  readAt: z.string().datetime({ offset: true }).nullable(),
  createdAt: z.string().datetime({ offset: true }),
})
const countSchema = z.object({ unreadCount: z.number().int().nonnegative() })
const pageSchema = countSchema.extend({
  items: z.array(itemSchema).max(30),
  nextCursor: sequenceSchema.nullable(),
  watermark: sequenceSchema.nullable(),
})

export type ActivityItem = z.infer<typeof itemSchema>
export type ActivityFilter = 'all' | 'unread'
export type ActivityKind = 'all' | ActivityItem['kind']

interface ActivityState {
  items: ActivityItem[]
  unreadCount: number
  filter: ActivityFilter
  kind: ActivityKind
  cursor: string | null
  previous: (string | null)[]
  nextCursor: string | null
  watermark: string | null
  visible: boolean
  loading: boolean
  loaded: boolean
  saving: boolean
  error: string | null
  countError: string | null
  actionError: string | null
  load: () => Promise<void>
  refreshCount: () => Promise<void>
  sync: () => Promise<void>
  setVisible: (visible: boolean) => void
  setFilters: (filter: ActivityFilter, kind: ActivityKind) => Promise<void>
  next: () => Promise<void>
  back: () => Promise<void>
  markRead: (id: string) => Promise<Result>
  markAllRead: () => Promise<Result>
}

const initial = {
  items: [], unreadCount: 0, filter: 'all' as ActivityFilter, kind: 'all' as ActivityKind,
  cursor: null, previous: [], nextCursor: null, watermark: null,
  visible: false, loading: false, loaded: false, saving: false,
  error: null, countError: null, actionError: null,
}
let generation = 0
let pageRequest = 0
let countRequest = 0

export const useActivityStore = create<ActivityState>((set, get) => {
  async function saveRead(id?: string): Promise<Result> {
    const token = useAuthStore.getState().token
    const through = get().watermark
    if (get().saving) return { ok: false, message: 'An activity change is still saving.' }
    if (!token || (!id && !through)) {
      const message = !token ? 'Sign in again to update activity.' : 'Refresh your activity before marking all read.'
      set({ actionError: message })
      return { ok: false, message }
    }
    const session = generation
    ++pageRequest
    ++countRequest
    set({ saving: true, loading: false, actionError: null })
    try {
      const response = await request(id ? '/activity/' + id + '/read' : '/activity/read-all', token, {
        method: 'PUT', ...(id ? {} : { body: { through } }),
      })
      if (session !== generation) return { ok: false, message: 'Your session changed.' }
      z.object({ ok: z.literal(true) }).parse(response)
      if (id) {
        set((state) => ({
          items: state.filter === 'unread' ? state.items.filter((item) => item.id !== id) :
            state.items.map((item) => item.id === id ? { ...item, readAt: item.readAt ?? new Date().toISOString() } : item),
        }))
      } else {
        set({ cursor: null, previous: [], items: [], loaded: false, nextCursor: null })
      }
    } catch (error) {
      if (session !== generation) return { ok: false, message: 'Your session changed.' }
      const message = failure(error, 'Activity could not be marked read. Please retry.')
      set({ actionError: message })
      return { ok: false, message }
    } finally {
      if (session === generation) set({ saving: false })
    }
    // Refresh even without a socket, and include updates that arrived while saving.
    await get().sync()
    return session === generation ? { ok: true } : { ok: false, message: 'Your session changed.' }
  }

  return {
    ...initial,
    setVisible: (visible) => set({ visible }),
    sync: () => get().visible ? get().load() : get().refreshCount(),
    load: async () => {
      const token = useAuthStore.getState().token
      if (!token || get().saving) return
      const session = generation
      const current = ++pageRequest
      const countVersion = ++countRequest
      const { filter, kind, cursor } = get()
      set({ loading: true, error: null })
      try {
        const data = pageSchema.parse(await request('/activity' + query({
          filter, kind: kind === 'all' ? undefined : kind, before: cursor ?? undefined,
        }), token))
        if (session !== generation || current !== pageRequest) return
        const { unreadCount, ...page } = data
        set({ ...page, loaded: true, ...(countVersion === countRequest ? { unreadCount, countError: null } : {}) })
      } catch (error) {
        if (session === generation && current === pageRequest) set({ error: failure(error, 'Activity could not be loaded. Please retry.') })
      } finally {
        if (session === generation && current === pageRequest) set({ loading: false })
      }
    },
    refreshCount: async () => {
      const token = useAuthStore.getState().token
      if (!token || get().saving) return
      const session = generation
      const current = ++countRequest
      try {
        const data = countSchema.parse(await request('/activity/unread-count', token))
        if (session === generation && current === countRequest) set({ ...data, countError: null })
      } catch (error) {
        if (session === generation && current === countRequest) set({ countError: failure(error, 'Activity notifications could not be synced.') })
      }
    },
    setFilters: async (filter, kind) => {
      if (get().saving) return
      set({ filter, kind, cursor: null, previous: [], items: [], loaded: false, nextCursor: null })
      await get().load()
    },
    next: async () => {
      const { loading, saving, nextCursor, cursor, previous } = get()
      if (loading || saving || !nextCursor) return
      set({ cursor: nextCursor, previous: [...previous, cursor], items: [], loaded: false, nextCursor: null })
      await get().load()
    },
    back: async () => {
      const { loading, saving, previous } = get()
      if (loading || saving || !previous.length) return
      set({ cursor: previous[previous.length - 1], previous: previous.slice(0, -1), items: [], loaded: false, nextCursor: null })
      await get().load()
    },
    markRead: (id) => saveRead(id),
    markAllRead: () => saveRead(),
  }
})

onSessionReset(() => {
  ++generation
  useActivityStore.setState({ ...initial })
})
