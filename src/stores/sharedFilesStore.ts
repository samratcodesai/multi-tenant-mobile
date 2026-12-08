import { create } from 'zustand'
import { z } from 'zod'
import { failure, query, request } from '../lib/http'
import { attachmentSchema } from '../lib/schemas'
import { onSessionReset } from '../lib/session'
import { useAuthStore } from './authStore'

const fileSchema = attachmentSchema.extend({
  kind: z.literal('channel'),
  messageId: z.string().uuid(),
  conversationId: z.string().uuid(),
  conversationName: z.string(),
  sharedBy: z.string(),
  sharedAt: z.string().datetime(),
  parentMessageId: z.string().uuid().nullable(),
})
const pageSchema = z.object({
  items: z.array(fileSchema).max(20),
  nextCursor: z.string().min(1).max(2048).nullable(),
})

export type SharedFile = z.infer<typeof fileSchema>
export type SharedFileType = 'all' | 'image' | 'document' | 'media' | 'archive'

interface SharedFilesState {
  query: string
  type: SharedFileType
  items: SharedFile[]
  nextCursor: string | null
  loading: boolean
  loaded: boolean
  error: string | null
  setFilters: (changes: { query?: string; type?: SharedFileType }) => void
  load: (token: string, more?: boolean) => Promise<void>
  reset: () => void
}

const initial = {
  query: '',
  type: 'all' as SharedFileType,
  items: [] as SharedFile[],
  nextCursor: null,
  loading: false,
  loaded: false,
  error: null,
}
let generation = 0
let controller: AbortController | null = null

export const useSharedFilesStore = create<SharedFilesState>((set, get) => ({
  ...initial,
  setFilters: (changes) => {
    const state = get()
    if ((changes.query === undefined || changes.query === state.query) &&
      (changes.type === undefined || changes.type === state.type)) return
    ++generation
    controller?.abort()
    set({ ...changes, items: [], nextCursor: null, loading: false, loaded: false, error: null })
  },
  reset: () => {
    ++generation
    controller?.abort()
    controller = null
    set({ ...initial })
  },
  load: async (token, more = false) => {
    if (useAuthStore.getState().token !== token || (more && (get().loading || !get().nextCursor))) return
    controller?.abort()
    const abort = new AbortController()
    controller = abort
    const current = ++generation
    const active = () => current === generation && useAuthStore.getState().token === token && !abort.signal.aborted
    const { query: search, type } = get()
    const cursor = more ? get().nextCursor : null
    set({ loading: true, error: null, ...(!more ? { items: [], nextCursor: null, loaded: false } : {}) })
    try {
      const page = pageSchema.parse(await request('/attachments' + query({
        q: search.trim(),
        scope: 'channel',
        type,
        cursor: cursor ?? undefined,
      }), token, { signal: abort.signal }))
      if (page.nextCursor && (page.nextCursor === cursor || !page.items.length)) {
        throw new Error('Files cursor did not advance.')
      }
      if (active()) {
        set((state) => ({
          items: more
            ? [...state.items, ...page.items.filter((file) => !state.items.some((loaded) => loaded.id === file.id))]
            : page.items,
          nextCursor: page.nextCursor,
          loading: false,
          loaded: true,
        }))
      }
    } catch (error) {
      if (active()) set({ loading: false, error: failure(error, 'Shared files could not be loaded. Please retry.') })
    } finally {
      if (controller === abort) controller = null
    }
  },
}))

onSessionReset(() => useSharedFilesStore.getState().reset())
