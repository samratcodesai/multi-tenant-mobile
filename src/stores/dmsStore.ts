import { create } from 'zustand'
import { z } from 'zod'
import { failure, query, request } from '../lib/http'
import { emptyPage } from '../lib/history'
import type { HistoryPage } from '../lib/history'
import { MAX_STATUS_MESSAGE_LENGTH } from '../lib/presence'
import type { PresenceEntry, PresenceInfo } from '../lib/presence'
import { identityImageUrlSchema, mergeRows, mutationFields, preferRevision, sequenceSchema } from '../lib/schemas'
import type { MutableMessage, ReactionType } from '../lib/schemas'
import { onSessionReset } from '../lib/session'
import { useAuthStore } from './authStore'

export const dmMessageSchema = z.object({
  ...mutationFields,
  id: z.string(),
  senderId: z.string(),
  senderName: z.string(),
  content: z.string(),
  receiverId: z.string(),
  createdAt: z.string(),
  sequence: sequenceSchema,
  replyTo: z
    .object({ id: z.string().uuid(), senderName: z.string(), content: z.string(), deleted: z.boolean().optional() })
    .nullable()
    .optional(),
})
const usersSchema = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    email: z.string(),
    avatarUrl: identityImageUrlSchema.optional(),
    tag: z.string().nullable().optional(),
    // A bad status message must never drop a member from the list.
    statusMessage: z.string().max(MAX_STATUS_MESSAGE_LENGTH).nullable().optional().catch(null),
    lastSeenAt: z.string().nullable().optional().catch(null),
  }),
)
const pageSchema = z.object({ items: z.array(dmMessageSchema), nextCursor: sequenceSchema.nullable() })

export type DMUser = z.infer<typeof usersSchema>[number]
export interface DMMessage extends MutableMessage {
  senderId: string
  senderName: string
  content: string
  receiverId: string
  replyTo?: { id: string; senderName: string; content: string; deleted?: boolean } | null
}

interface DMsState {
  users: DMUser[]
  usersError: string | null
  statuses: Record<string, PresenceInfo>
  presenceReady: boolean
  byUser: Record<string, DMMessage[]>
  pages: Record<string, HistoryPage>
  hiddenIds: Record<string, true>
  fetchUsers: () => Promise<void>
  fetchLatest: (userId: string) => Promise<void>
  fetchOlder: (userId: string) => Promise<void>
  setPresence: (entries: PresenceEntry[]) => void
  setUserPresence: (entry: PresenceEntry) => void
  addMessage: (message: DMMessage & { tempId?: string }) => void
  receive: (value: unknown) => void
  update: (value: unknown) => void
  removeTemp: (userId: string, tempId: string) => void
  markHidden: (messageId: string) => void
  hideMessage: (message: DMMessage) => Promise<void>
  changeMessage: (message: DMMessage, content?: string) => Promise<void>
  react: (message: DMMessage, emoji: ReactionType, active: boolean) => Promise<void>
}

let generation = 0

function partnerOf(message: { senderId: string; receiverId: string }) {
  const me = useAuthStore.getState().user?.id
  return message.senderId === me ? message.receiverId : message.senderId
}

function redactQuotes(rows: DMMessage[], deleted: DMMessage) {
  return rows.map((row) =>
    row.replyTo?.id === deleted.id ? { ...row, replyTo: { ...row.replyTo, content: 'Message deleted', deleted: true } } : row,
  )
}

export const useDMsStore = create<DMsState>((set, get) => {
  async function load(userId: string, before?: string) {
    const token = useAuthStore.getState().token
    const page = get().pages[userId] ?? emptyPage
    if (!token || page.loading || (before && page.nextCursor !== before)) return
    const current = generation
    set((state) => ({ pages: { ...state.pages, [userId]: { ...page, loading: true, error: null } } }))
    try {
      const data = pageSchema.parse(await request('/dms/' + userId + '/page' + query({ before }), token))
      if (current !== generation) return
      set((state) => ({
        byUser: {
          ...state.byUser,
          [userId]: mergeRows(
            state.byUser[userId] ?? [],
            data.items.filter((row) => !state.hiddenIds[row.id]),
          ),
        },
        pages: {
          ...state.pages,
          [userId]: {
            nextCursor: before || !page.loaded ? data.nextCursor : state.pages[userId]?.nextCursor ?? data.nextCursor,
            loading: false,
            loaded: true,
            error: null,
          },
        },
      }))
    } catch (error) {
      if (current === generation)
        set((state) => ({
          pages: {
            ...state.pages,
            [userId]: { ...page, loading: false, error: failure(error, 'Messages could not be loaded. Please retry.') },
          },
        }))
    }
  }

  function otherIdFor(message: DMMessage) {
    const otherId = partnerOf(message)
    const token = useAuthStore.getState().token
    if (!token) throw new Error('Sign in before changing a message.')
    return { otherId, token }
  }

  return {
    users: [],
    usersError: null,
    statuses: {},
    presenceReady: false,
    byUser: {},
    pages: {},
    hiddenIds: {},

    fetchUsers: async () => {
      const token = useAuthStore.getState().token
      if (!token) return
      const current = generation
      try {
        const users = usersSchema.parse(await request('/users', token))
        if (current !== generation) return
        set({ users, usersError: null })
        const me = useAuthStore.getState().user
        const own = users.find((user) => user.id === me?.id)
        if (me && own) useAuthStore.getState().setUser({ ...me, name: own.name, avatarUrl: own.avatarUrl ?? null })
      } catch (error) {
        if (current === generation) set({ usersError: failure(error, 'Members could not be loaded.') })
      }
    },

    fetchLatest: (userId) => load(userId),
    fetchOlder: (userId) => {
      const cursor = get().pages[userId]?.nextCursor
      return cursor ? load(userId, cursor) : Promise.resolve()
    },

    // A snapshot lists everyone visible right now, so it replaces what was known before.
    setPresence: (entries) =>
      set({
        statuses: Object.fromEntries(entries.map(({ userId, ...info }) => [userId, info])),
        presenceReady: true,
      }),
    setUserPresence: ({ userId, ...info }) =>
      set((state) => ({
        statuses: { ...state.statuses, [userId]: { ...state.statuses[userId], ...info } },
      })),

    addMessage: (message) => {
      if (get().hiddenIds[message.id]) return
      const otherId = partnerOf(message)
      set((state) => ({ byUser: { ...state.byUser, [otherId]: mergeRows(state.byUser[otherId] ?? [], [message]) } }))
    },

    receive: (value) => {
      const parsed = dmMessageSchema.extend({ tempId: z.string().optional() }).safeParse(value)
      const me = useAuthStore.getState().user?.id
      if (!parsed.success || (parsed.data.senderId !== me && parsed.data.receiverId !== me)) return
      get().addMessage(parsed.data)
    },

    update: (value) => {
      const parsed = dmMessageSchema.safeParse(value)
      if (!parsed.success) return
      const message = parsed.data
      const otherId = partnerOf(message)
      set((state) => {
        const rows = (state.byUser[otherId] ?? []).map((row) => (row.id === message.id ? preferRevision(row, message) : row))
        return { byUser: { ...state.byUser, [otherId]: message.deletedAt ? redactQuotes(rows, message) : rows } }
      })
    },

    removeTemp: (userId, tempId) =>
      set((state) => ({
        byUser: { ...state.byUser, [userId]: (state.byUser[userId] ?? []).filter((row) => row.id !== tempId) },
      })),

    markHidden: (messageId) =>
      set((state) => ({
        hiddenIds: { ...state.hiddenIds, [messageId]: true },
        byUser: Object.fromEntries(Object.entries(state.byUser).map(([id, rows]) => [id, rows.filter((row) => row.id !== messageId)])),
      })),

    hideMessage: async (message) => {
      const { otherId, token } = otherIdFor(message)
      await request('/dms/' + otherId + '/messages/' + message.id + '/hide', token, { method: 'POST' })
      get().markHidden(message.id)
    },

    changeMessage: async (message, content) => {
      const { otherId, token } = otherIdFor(message)
      const saved = await request('/dms/' + otherId + '/messages/' + message.id, token, {
        method: content === undefined ? 'DELETE' : 'PATCH',
        body: { revision: message.revision ?? 1, ...(content !== undefined ? { content } : {}) },
      })
      get().update(saved)
    },

    react: async (message, emoji, active) => {
      const { otherId, token } = otherIdFor(message)
      const saved = await request('/dms/' + otherId + '/messages/' + message.id + '/reactions', token, {
        method: 'PUT',
        body: { emoji, active },
      })
      get().update(saved)
    },
  }
})

export function invalidateDMs(userId?: string) {
  useDMsStore.setState((state) => ({
    pages: userId
      ? { ...state.pages, [userId]: { ...(state.pages[userId] ?? emptyPage), loaded: false } }
      : Object.fromEntries(Object.entries(state.pages).map(([id, page]) => [id, { ...page, loaded: false }])),
  }))
}

onSessionReset(() => {
  ++generation
  useDMsStore.setState({ users: [], usersError: null, statuses: {}, presenceReady: false, byUser: {}, pages: {}, hiddenIds: {} })
})
