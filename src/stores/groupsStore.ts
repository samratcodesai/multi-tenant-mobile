import { create } from 'zustand'
import { z } from 'zod'
import { failure, HttpError, request } from '../lib/http'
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
  detailErrors: Record<string, string | undefined>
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
let rosterRequest = 0
const memberships = new Map<string, number>()
const readPositions = new Map<string, bigint>()

export const useGroupsStore = create<GroupsState>((set, get) => {
  function token() {
    const value = useAuthStore.getState().token
    if (!value) throw new Error('Sign in again.')
    return value
  }

  function clearMembership(id: string) {
    ++rosterRequest
    memberships.set(id, (memberships.get(id) ?? 0) + 1)
    readPositions.delete(id)
    set((state) => {
      const details = { ...state.details }, detailErrors = { ...state.detailErrors }, byGroup = { ...state.byGroup }, pages = { ...state.pages }
      delete details[id]; delete detailErrors[id]; delete byGroup[id]; delete pages[id]
      return { details, detailErrors, byGroup, pages, groups: state.groups.filter((group) => group.id !== id) }
    })
  }

  async function loadPage(id: string, before?: string) {
    const auth = useAuthStore.getState().token
    const page = get().pages[id] ?? emptyPage
    if (!auth || page.loading || (before && page.nextCursor !== before)) return
    const current = generation
    const membership = memberships.get(id)
    set((state) => ({ pages: { ...state.pages, [id]: { ...page, loading: true, error: null } } }))
    try {
      const data = pageSchema.parse(await request('/groups/' + id + '/messages' + (before ? '?before=' + before : ''), auth))
      if (current !== generation || membership !== memberships.get(id)) return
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
      if (current !== generation || membership !== memberships.get(id)) return
      if (error instanceof HttpError && (error.status === 403 || error.status === 404)) {
        clearMembership(id)
        set({ error: failure(error) })
      } else {
        set((state) => ({
          pages: {
            ...state.pages,
            [id]: { ...page, loading: false, error: failure(error, 'Messages could not be loaded. Please retry.') },
          },
        }))
      }
    }
  }

  return {
    groups: [],
    details: {},
    detailErrors: {},
    byGroup: {},
    pages: {},
    error: null,

    load: async () => {
      const auth = useAuthStore.getState().token
      if (!auth) return
      const current = generation
      const version = ++rosterRequest
      try {
        const groups = z.array(summarySchema).parse(await request('/groups', auth))
        if (current !== generation || version !== rosterRequest) return
        const joined = new Map(groups.map((group) => [group.id, group.sinceSequence]))
        for (const previous of get().groups) {
          if (joined.get(previous.id) !== previous.sinceSequence) clearMembership(previous.id)
        }
        set({ groups, error: null })
      } catch (error) {
        if (current === generation && version === rosterRequest) set({ error: failure(error, 'Groups could not be loaded.') })
      }
    },

    detail: async (id) => {
      const current = generation
      const membership = memberships.get(id)
      try {
        const group = detailSchema.parse(await request('/groups/' + id, token()))
        if (current === generation && membership === memberships.get(id)) {
          set((state) => ({
            detailErrors: { ...state.detailErrors, [id]: undefined },
            details: { ...state.details, [id]: (state.details[id]?.revision ?? 0) > group.revision ? state.details[id] : group },
          }))
        }
      } catch (error) {
        if (current === generation && membership === memberships.get(id)) {
          if (error instanceof HttpError && (error.status === 403 || error.status === 404)) clearMembership(id)
          else set((state) => ({ detailErrors: { ...state.detailErrors, [id]: failure(error, 'Group details could not be loaded.') } }))
        }
      }
    },

    createGroup: async (name, memberIds) => {
      const current = generation
      try {
        const group = detailSchema.parse(await request('/groups', token(), { method: 'POST', body: { name: name.trim(), memberIds } }))
        if (current !== generation) return { ok: false, message: 'Your session changed.' }
        set((state) => ({ details: { ...state.details, [group.id]: group },
          groups: [{ ...group, unreadCount: 0 }, ...state.groups.filter((row) => row.id !== group.id)] }))
        await get().load()
        if (current !== generation) return { ok: false, message: 'Your session changed.' }
        return { ok: true, group }
      } catch (error) {
        return { ok: false, message: failure(error) }
      }
    },

    changeMembers: async (id, memberIds, removeId) => {
      const current = generation
      const leaving = !!removeId && removeId === useAuthStore.getState().user?.id
      try {
        const result = await request(
          '/groups/' + id + '/members' + (removeId ? '/' + removeId : ''),
          token(),
          removeId ? { method: 'DELETE' } : { method: 'POST', body: { memberIds } },
        )
        if (current !== generation) return { ok: false, message: 'Your session changed.' }
        z.object({ ok: z.literal(true) }).parse(result)
        if (leaving) clearMembership(id)
        await Promise.all([leaving ? undefined : get().detail(id), get().load()])
        if (current !== generation) return { ok: false, message: 'Your session changed.' }
        return { ok: true }
      } catch (error) {
        return { ok: false, message: failure(error, 'Membership change not confirmed. Reload the group before retrying.') }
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
      if (!group || BigInt(message.sequence) <= BigInt(group.sinceSequence)) return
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
  memberships.clear()
  readPositions.clear()
  useGroupsStore.setState({ groups: [], details: {}, detailErrors: {}, byGroup: {}, pages: {}, error: null })
})
