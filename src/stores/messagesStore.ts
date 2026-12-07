import { create } from 'zustand'
import { z } from 'zod'
import { failure, query, request } from '../lib/http'
import { emptyPage } from '../lib/history'
import type { HistoryPage } from '../lib/history'
import { mergeRows, mutationFields, preferRevision, sequenceSchema } from '../lib/schemas'
import type { MutableMessage, ReactionType } from '../lib/schemas'
import { onSessionReset } from '../lib/session'
import { useAuthStore } from './authStore'

export const messageSchema = z.object({
  ...mutationFields,
  id: z.string(),
  userId: z.string(),
  userName: z.string(),
  content: z.string(),
  channelId: z.string(),
  createdAt: z.string(),
  sequence: sequenceSchema,
  parentMessageId: z.string().uuid().nullable().optional(),
})
const pageSchema = z.object({
  items: z.array(messageSchema),
  nextCursor: sequenceSchema.nullable(),
  replyCounts: z.record(z.string(), z.number().int().nonnegative()).optional(),
})
const threadPageSchema = pageSchema.extend({
  root: messageSchema,
})

export interface Message extends MutableMessage {
  userId: string
  userName: string
  content: string
  channelId: string
  parentMessageId?: string | null
}

interface MessagesState {
  byChannel: Record<string, Message[]>
  byThread: Record<string, Message[]>
  pages: Record<string, HistoryPage>
  threadPages: Record<string, HistoryPage>
  replyCounts: Record<string, number>
  fetchLatest: (channelId: string) => Promise<void>
  fetchOlder: (channelId: string) => Promise<void>
  fetchThreadLatest: (channelId: string, rootId: string) => Promise<void>
  fetchThreadOlder: (channelId: string, rootId: string) => Promise<void>
  addMessage: (message: Message & { tempId?: string }) => void
  receive: (value: unknown) => void
  update: (value: unknown) => void
  removeTemp: (channelId: string, tempId: string) => void
  changeMessage: (message: Message, content?: string) => Promise<void>
  react: (message: Message, emoji: ReactionType, active: boolean) => Promise<void>
}

let generation = 0

export const useMessagesStore = create<MessagesState>((set, get) => {
  async function load(channelId: string, before?: string) {
    const token = useAuthStore.getState().token
    const page = get().pages[channelId] ?? emptyPage
    if (!token || page.loading || (before && page.nextCursor !== before)) return
    const current = generation
    set((state) => ({ pages: { ...state.pages, [channelId]: { ...page, loading: true, error: null } } }))
    try {
      const data = pageSchema.parse(await request('/channels/' + channelId + '/messages/page' + query({ before }), token))
      if (current !== generation) return
      set((state) => ({
        byChannel: { ...state.byChannel, [channelId]: mergeRows(state.byChannel[channelId] ?? [], data.items) },
        replyCounts: { ...state.replyCounts, ...data.replyCounts },
        pages: {
          ...state.pages,
          [channelId]: {
            nextCursor: before || !page.loaded ? data.nextCursor : state.pages[channelId]?.nextCursor ?? data.nextCursor,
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
            [channelId]: { ...page, loading: false, error: failure(error, 'Messages could not be loaded. Please retry.') },
          },
        }))
    }
  }

  async function loadThread(channelId: string, rootId: string, before?: string) {
    const token = useAuthStore.getState().token
    const page = get().threadPages[rootId] ?? emptyPage
    if (!token || page.loading || (before && page.nextCursor !== before)) return
    const current = generation
    set((state) => ({ threadPages: { ...state.threadPages, [rootId]: { ...page, loading: true, error: null } } }))
    try {
      const data = threadPageSchema.parse(
        await request('/channels/' + channelId + '/messages/page' + query({ thread: rootId, before }), token),
      )
      if (current !== generation) return
      set((state) => ({
        byThread: {
          ...state.byThread,
          [rootId]: mergeRows(state.byThread[rootId] ?? [], [data.root, ...data.items]),
        },
        replyCounts: { ...state.replyCounts, ...data.replyCounts },
        threadPages: {
          ...state.threadPages,
          [rootId]: {
            nextCursor: before || !page.loaded ? data.nextCursor : state.threadPages[rootId]?.nextCursor ?? data.nextCursor,
            loading: false,
            loaded: true,
            error: null,
          },
        },
      }))
    } catch (error) {
      if (current === generation) {
        set((state) => ({
          threadPages: {
            ...state.threadPages,
            [rootId]: { ...page, loading: false, error: failure(error, 'Thread messages could not be loaded. Please retry.') },
          },
        }))
      }
    }
  }

  return {
    byChannel: {},
    byThread: {},
    pages: {},
    threadPages: {},
    replyCounts: {},
    fetchLatest: (channelId) => load(channelId),
    fetchOlder: (channelId) => {
      const cursor = get().pages[channelId]?.nextCursor
      return cursor ? load(channelId, cursor) : Promise.resolve()
    },
    fetchThreadLatest: (channelId, rootId) => loadThread(channelId, rootId),
    fetchThreadOlder: (channelId, rootId) => {
      const cursor = get().threadPages[rootId]?.nextCursor
      return cursor ? loadThread(channelId, rootId, cursor) : Promise.resolve()
    },

    addMessage: (message) =>
      set((state) => {
        const existing = state.byChannel[message.channelId] ?? []
        const fresh = !!message.sequence && !existing.some((row) => row.id === message.id)
        const rootId = message.parentMessageId
        return {
          byChannel: { ...state.byChannel, [message.channelId]: mergeRows(existing, [message]) },
          byThread: rootId && state.byThread[rootId]
            ? { ...state.byThread, [rootId]: mergeRows(state.byThread[rootId], [message]) }
            : !rootId && state.byThread[message.id]
              ? { ...state.byThread, [message.id]: mergeRows(state.byThread[message.id], [message]) }
              : state.byThread,
          replyCounts: fresh && rootId ? { ...state.replyCounts, [rootId]: (state.replyCounts[rootId] ?? 0) + 1 } : state.replyCounts,
        }
      }),

    receive: (value) => {
      const parsed = messageSchema.extend({ tempId: z.string().optional() }).safeParse(value)
      if (parsed.success) get().addMessage(parsed.data)
    },

    update: (value) => {
      const parsed = messageSchema.safeParse(value)
      if (!parsed.success) return
      const message = parsed.data
      set((state) => ({
        byChannel: {
          ...state.byChannel,
          [message.channelId]: (state.byChannel[message.channelId] ?? []).map((row) =>
            row.id === message.id ? preferRevision(row, message) : row,
          ),
        },
        byThread: Object.fromEntries(
          Object.entries(state.byThread).map(([rootId, rows]) => [
            rootId,
            rows.map((row) => row.id === message.id ? preferRevision(row, message) : row),
          ]),
        ),
      }))
    },

    removeTemp: (channelId, tempId) =>
      set((state) => ({
        byChannel: { ...state.byChannel, [channelId]: (state.byChannel[channelId] ?? []).filter((row) => row.id !== tempId) },
        byThread: Object.fromEntries(
          Object.entries(state.byThread).map(([rootId, rows]) => [rootId, rows.filter((row) => row.id !== tempId)]),
        ),
      })),

    changeMessage: async (message, content) => {
      const token = useAuthStore.getState().token
      if (!token) throw new Error('Sign in before changing a message.')
      const saved = await request('/channels/' + message.channelId + '/messages/' + message.id, token, {
        method: content === undefined ? 'DELETE' : 'PATCH',
        body: { revision: message.revision ?? 1, ...(content !== undefined ? { content } : {}) },
      })
      get().update(saved)
    },

    react: async (message, emoji, active) => {
      const token = useAuthStore.getState().token
      if (!token) throw new Error('Sign in before reacting.')
      const saved = await request('/channels/' + message.channelId + '/messages/' + message.id + '/reactions', token, {
        method: 'PUT',
        body: { emoji, active },
      })
      get().update(saved)
    },
  }
})

/** Forces the next open of a conversation (or every conversation) to reload from the server. */
export function invalidateChannel(channelId?: string) {
  useMessagesStore.setState((state) => ({
    pages: channelId
      ? { ...state.pages, [channelId]: { ...(state.pages[channelId] ?? emptyPage), loaded: false } }
      : Object.fromEntries(Object.entries(state.pages).map(([id, page]) => [id, { ...page, loaded: false }])),
    threadPages: Object.fromEntries(Object.entries(state.threadPages).map(([id, page]) => [id, { ...page, loaded: false }])),
  }))
}

onSessionReset(() => {
  ++generation
  useMessagesStore.setState({ byChannel: {}, byThread: {}, pages: {}, threadPages: {}, replyCounts: {} })
})
