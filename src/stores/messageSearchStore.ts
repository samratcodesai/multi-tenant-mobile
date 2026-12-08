import { create } from 'zustand'
import { z } from 'zod'
import { HttpError, query, request } from '../lib/http'
import { onSessionReset } from '../lib/session'
import { useAuthStore } from './authStore'

const messageSchema = z.object({
  id: z.string().uuid(),
  kind: z.enum(['channel', 'dm']),
  conversationId: z.string().uuid(),
  conversationName: z.string(),
  senderName: z.string(),
  content: z.string(),
  createdAt: z.string(),
  revision: z.number().int().positive(),
  deletedAt: z.string().nullable(),
  parentMessageId: z.string().uuid().nullable(),
})
const resultsSchema = z.object({ items: z.array(messageSchema).max(20), nextCursor: z.string().max(2048).nullable() })
const contextSchema = z.object({ targetId: z.string().uuid(), items: z.array(messageSchema).min(1).max(21) })
export type SearchMessage = z.infer<typeof messageSchema>
type MessageContext = z.infer<typeof contextSchema>
type SearchTarget = Pick<SearchMessage, 'kind' | 'conversationId' | 'id'>
const unavailableMessage = 'This message is no longer available in this conversation.'

let searchRequest = 0
let contextRequest = 0
let searchAbort: AbortController | undefined
let contextAbort: AbortController | undefined

export function searchExcerpt(content: string, search: string) {
  const term = search.trim()
  const index = content.toLowerCase().indexOf(term.toLowerCase())
  if (!term || index < 0) return { before: content.slice(0, 160) + (content.length > 160 ? '...' : ''), match: '', after: '' }
  const start = Math.max(0, index - 24)
  const end = Math.min(content.length, index + term.length + 100)
  return {
    before: (start ? '...' : '') + content.slice(start, index),
    match: content.slice(index, index + term.length),
    after: content.slice(index + term.length, end) + (end < content.length ? '...' : ''),
  }
}

interface MessageSearchState {
  query: string
  items: SearchMessage[]
  nextCursor: string | null
  loading: boolean
  error: string | null
  context: MessageContext | null
  contextLoading: boolean
  contextError: string | null
  setQuery: (value: string) => void
  search: (token: string, more?: boolean) => Promise<void>
  loadContext: (target: SearchTarget, token: string) => Promise<void>
  reset: () => void
}

export const useMessageSearchStore = create<MessageSearchState>((set, get) => {
  function reset() {
    ++searchRequest
    ++contextRequest
    searchAbort?.abort()
    contextAbort?.abort()
    set({
      query: '', items: [], nextCursor: null, loading: false, error: null,
      context: null, contextLoading: false, contextError: null,
    })
  }

  return {
    query: '', items: [], nextCursor: null, loading: false, error: null,
    context: null, contextLoading: false, contextError: null,
    setQuery: (value) => {
      ++searchRequest
      ++contextRequest
      searchAbort?.abort()
      contextAbort?.abort()
      set({ query: value, items: [], nextCursor: null, loading: false, error: null, context: null, contextLoading: false, contextError: null })
    },
    search: async (token, more = false) => {
      const term = get().query.trim()
      if (useAuthStore.getState().token !== token || term.length < 2 || term.length > 200 ||
        (more && (get().loading || !get().nextCursor))) return
      searchAbort?.abort()
      const controller = new AbortController()
      searchAbort = controller
      const current = ++searchRequest
      const cursor = more ? get().nextCursor : null
      const active = () => current === searchRequest && !controller.signal.aborted && useAuthStore.getState().token === token
      set({ loading: true, error: null, ...(!more ? { items: [], nextCursor: null } : {}) })
      try {
        const data = resultsSchema.parse(await request('/search' + query({ q: term, cursor: cursor ?? undefined }), token, { signal: controller.signal }))
        if (data.nextCursor && (data.nextCursor === cursor || !data.items.length)) throw new Error('Search cursor did not advance.')
        if (data.items.some((item) => item.deletedAt)) throw new Error('Search returned a deleted message.')
        if (active()) set((state) => ({
          items: more
            ? [...state.items, ...data.items.filter((item) => !state.items.some((old) => old.id === item.id && old.kind === item.kind))]
            : data.items,
          nextCursor: data.nextCursor,
          loading: false,
        }))
      } catch (error) {
        if (active()) set({ loading: false, error: error instanceof Error ? error.message : 'Search could not be loaded. Please retry.' })
      }
    },
    loadContext: async (target, token) => {
      if (useAuthStore.getState().token !== token) return
      contextAbort?.abort()
      const controller = new AbortController()
      contextAbort = controller
      const current = ++contextRequest
      const active = () => current === contextRequest && !controller.signal.aborted && useAuthStore.getState().token === token
      set({ context: null, contextLoading: true, contextError: null })
      try {
        const data = contextSchema.parse(await request('/search/context' + query({
          kind: target.kind, conversationId: target.conversationId, messageId: target.id,
        }), token, { signal: controller.signal }))
        if (data.targetId !== target.id || !data.items.some((item) => item.id === target.id && !item.deletedAt) ||
          data.items.some((item) => item.kind !== target.kind || item.conversationId !== target.conversationId)) {
          throw new Error('Invalid message context.')
        }
        if (active()) set({ context: data, contextLoading: false })
      } catch (error) {
        if (!active()) return
        const message = error instanceof HttpError && error.status === 404
          ? unavailableMessage
          : error instanceof Error ? error.message : 'Message context could not be loaded. Please retry.'
        set({ context: null, contextLoading: false, contextError: message })
      }
    },
    reset,
  }
})

onSessionReset(() => useMessageSearchStore.getState().reset())
