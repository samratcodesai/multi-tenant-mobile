import { create } from 'zustand'
import { z } from 'zod'
import { failure, request } from '../lib/http'
import { emptyPage } from '../lib/history'
import type { HistoryPage } from '../lib/history'
import { attachmentSchema, mergeRows, preferRevision, reactionsSchema } from '../lib/schemas'
import type { ReactionType } from '../lib/schemas'
import { onSessionReset } from '../lib/session'
import { useAuthStore } from './authStore'

const sequence = z.string().regex(/^\d{1,19}$/)
const groupSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(100),
  revision: z.number().int().positive(),
  createdAt: z.string(),
  sinceSequence: sequence,
})
const summarySchema = groupSchema.extend({ unreadCount: z.number().int().nonnegative() })
const detailSchema = groupSchema.extend({ members: z.array(z.object({ id: z.string().uuid(), name: z.string(), joinedAt: z.string() })) })
export const groupMessageSchema = z.object({
  id: z.string().uuid(),
  groupId: z.string().uuid(),
  sequence,
  senderId: z.string().uuid(),
  senderName: z.string(),
  content: z.string().max(2000),
  createdAt: z.string(),
  revision: z.number().int().positive(),
  editedAt: z.string().nullable(),
  deletedAt: z.string().nullable(),
  attachments: z.array(attachmentSchema).max(5),
  reactions: reactionsSchema,
})
const pageSchema = z.object({ items: z.array(groupMessageSchema).max(50), nextCursor: sequence.nullable() })

export type Group = z.infer<typeof summarySchema>
export type GroupDetail = z.infer<typeof detailSchema>
export type GroupMessage = z.infer<typeof groupMessageSchema>
type GroupResult = { ok: true; group?: GroupDetail } | { ok: false; message: string }

interface GroupsState {
  groups: Group[]
  details: Record<string, GroupDetail>
  byGroup: Record<string, GroupMessage[]>
  pages: Record<string, HistoryPage>
  error: string | null
  load: () => Promise<void>
  detail: (id: string) => Promise<void>
  createGroup: (name: string, memberIds: string[]) => Promise<GroupResult>
  changeMembers: (id: string, memberIds: string[], removeId?: string) => Promise<GroupResult>
  fetchLatest: (id: string) => Promise<void>
  fetchOlder: (id: string) => Promise<void>
  invalidate: (id: string) => void
  receive: (value: unknown) => void
  send: (id: string, content: string, clientId: string, attachmentIds?: string[]) => Promise<GroupResult>
  mutate: (message: GroupMessage, content?: string) => Promise<GroupResult>
  react: (message: GroupMessage, emoji: ReactionType, active: boolean) => Promise<GroupResult>
  read: (id: string, through: string) => Promise<void>
}

let generation = 0
const readPositions = new Map<string, bigint>()

export const useGroupsStore = create<GroupsState>((set, get) => {
  function token() {
    const value = useAuthStore.getState().token
    if (!value) throw new Error('Sign in again.')
    return value
  }

  async function loadPage(id: string, before?: string) {
    const auth = useAuthStore.getState().token
    const page = get().pages[id] ?? emptyPage
    if (!auth || page.loading || (before && page.nextCursor !== before)) return
    const current = generation
    set((state) => ({ pages: { ...state.pages, [id]: { ...page, loading: true, error: null } } }))
    try {
      const data = pageSchema.parse(await request('/groups/' + id + '/messages' + (before ? '?before=' + before : ''), auth))
      if (current !== generation) return
      set((state) => ({
        byGroup: { ...state.byGroup, [id]: mergeRows(state.byGroup[id] ?? [], data.items) },
        pages: {
          ...state.pages,
          [id]: {
            nextCursor: before || !page.loaded ? data.nextCursor : state.pages[id]?.nextCursor ?? data.nextCursor,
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
            [id]: { ...page, loading: false, error: failure(error, 'Messages could not be loaded. Please retry.') },
          },
        }))
    }
  }

  return {
    groups: [],
    details: {},
    byGroup: {},
    pages: {},
    error: null,

    load: async () => {
      const auth = useAuthStore.getState().token
      if (!auth) return
      const current = generation
      try {
        const groups = z.array(summarySchema).parse(await request('/groups', auth))
        if (current === generation) set({ groups, error: null })
      } catch (error) {
        if (current === generation) set({ error: failure(error, 'Groups could not be loaded.') })
      }
    },

    detail: async (id) => {
      const current = generation
      try {
        const group = detailSchema.parse(await request('/groups/' + id, token()))
        if (current === generation) set((state) => ({ details: { ...state.details, [id]: group } }))
      } catch (error) {
        if (current === generation) set({ error: failure(error) })
      }
    },

    createGroup: async (name, memberIds) => {
      try {
        const group = detailSchema.parse(await request('/groups', token(), { method: 'POST', body: { name: name.trim(), memberIds } }))
        set((state) => ({ details: { ...state.details, [group.id]: group } }))
        await get().load()
        return { ok: true, group }
      } catch (error) {
        return { ok: false, message: failure(error) }
      }
    },

    changeMembers: async (id, memberIds, removeId) => {
      try {
        await request(
          '/groups/' + id + '/members' + (removeId ? '/' + removeId : ''),
          token(),
          removeId ? { method: 'DELETE' } : { method: 'POST', body: { memberIds } },
        )
        await Promise.all([get().detail(id), get().load()])
        return { ok: true }
      } catch (error) {
        return { ok: false, message: failure(error) }
      }
    },

    fetchLatest: (id) => loadPage(id),
    fetchOlder: (id) => {
      const cursor = get().pages[id]?.nextCursor
      return cursor ? loadPage(id, cursor) : Promise.resolve()
    },

    invalidate: (id) => {
      readPositions.delete(id)
      set((state) => ({ pages: { ...state.pages, [id]: { ...(state.pages[id] ?? emptyPage), loaded: false } } }))
    },

    receive: (value) => {
      const parsed = groupMessageSchema.safeParse(value)
      if (!parsed.success) return
      const message = parsed.data
      const group = get().groups.find((item) => item.id === message.groupId)
      if (group && BigInt(message.sequence) <= BigInt(group.sinceSequence)) return
      set((state) => {
        const rows = state.byGroup[message.groupId]
        if (!rows) return state
        const existing = rows.find((row) => row.id === message.id)
        return {
          byGroup: {
            ...state.byGroup,
            [message.groupId]: existing
              ? rows.map((row) => (row.id === message.id ? preferRevision(row, message) : row))
              : mergeRows(rows, [message]),
          },
        }
      })
    },

    send: async (id, content, clientId, attachmentIds = []) => {
      try {
        const message = groupMessageSchema.parse(
          await request('/groups/' + id + '/messages', token(), {
            method: 'POST',
            body: { content, clientId, attachmentIds },
          }),
        )
        get().receive(message)
        return { ok: true }
      } catch (error) {
        return { ok: false, message: failure(error) + ' Your draft is kept; retrying will not send a duplicate.' }
      }
    },

    mutate: async (message, content) => {
      try {
        const updated = await request('/groups/' + message.groupId + '/messages/' + message.id, token(), {
          method: content === undefined ? 'DELETE' : 'PATCH',
          body: { revision: message.revision, ...(content !== undefined ? { content } : {}) },
        })
        get().receive(updated)
        return { ok: true }
      } catch (error) {
        return { ok: false, message: failure(error) }
      }
    },

    react: async (message, emoji, active) => {
      try {
        get().receive(
          await request('/groups/' + message.groupId + '/messages/' + message.id + '/reactions', token(), {
            method: 'PUT',
            body: { emoji, active },
          }),
        )
        return { ok: true }
      } catch (error) {
        return { ok: false, message: failure(error) }
      }
    },

    read: async (id, through) => {
      const auth = useAuthStore.getState().token
      const position = BigInt(through)
      if (!auth || (readPositions.get(id) ?? 0n) >= position) return
      const current = generation
      readPositions.set(id, position)
      set((state) => ({ groups: state.groups.map((group) => (group.id === id ? { ...group, unreadCount: 0 } : group)) }))
      try {
        await request('/groups/' + id + '/read', auth, { method: 'POST', body: { through } })
      } catch (error) {
        if (current === generation) {
          readPositions.delete(id)
          set({ error: failure(error) })
        }
      }
    },
  }
})

onSessionReset(() => {
  ++generation
  readPositions.clear()
  useGroupsStore.setState({ groups: [], details: {}, byGroup: {}, pages: {}, error: null })
})
