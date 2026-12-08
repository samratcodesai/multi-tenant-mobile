import { create } from 'zustand'
import { z } from 'zod'
import { failure, request } from '../lib/http'
import type { Result } from '../lib/http'
import { HttpError } from '../lib/http'
import { identityImageUrlSchema } from '../lib/schemas'
import { onSessionReset } from '../lib/session'
import { useAuthStore } from './authStore'

const memberSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  avatarUrl: identityImageUrlSchema.optional(),
  email: z.string().email(),
  role: z.enum(['super_admin', 'owner', 'admin', 'member']),
  tag: z.string().nullable(),
  isActive: z.boolean(),
  removedAt: z.string().datetime({ offset: true }).nullable(),
})
const membersSchema = z.array(memberSchema)
const inviteSchema = z.object({
  name: z.string().trim().min(2, 'Full name must be at least 2 characters'),
  email: z.string().trim().toLowerCase().email('Enter a valid email').max(254),
  role: z.enum(['owner', 'admin', 'member']),
  tag: z.string().trim().max(60, 'Job title must be at most 60 characters').optional(),
})
const changesSchema = inviteSchema.partial().refine(
  (change) => Object.values(change).some((value) => value !== undefined),
  'Provide a name, email, access level, or job title to update.',
)
const setupTokenSchema = z.object({ setupToken: z.string().min(1) })
const updateSchema = z.object({
  member: memberSchema,
  setupToken: z.string().min(1).optional(),
  session: z.object({
    token: z.string().min(1),
    user: z.object({
      id: z.string().uuid(),
      name: z.string(),
      email: z.string().email(),
      orgId: z.string().min(1),
      role: z.enum(['owner', 'admin', 'member']),
      avatarUrl: identityImageUrlSchema.optional(),
    }),
  }).optional(),
})

export type WorkspaceMember = z.infer<typeof memberSchema>
export type MemberInvite = z.infer<typeof inviteSchema>
export type MemberChanges = z.infer<typeof changesSchema>
type ActorRole = 'owner' | 'admin'
type EditResult = Result & { setupToken?: string }

interface WorkspaceMembersState {
  members: WorkspaceMember[]
  loading: boolean
  saving: boolean
  error: string | null
  actionError: string | null
  load: () => Promise<void>
  invite: (input: MemberInvite) => Promise<Result & { setupToken?: string }>
  edit: (memberId: string, changes: MemberChanges) => Promise<EditResult>
  remove: (memberId: string) => Promise<Result>
}

let generation = 0
let session = 0

function actorRole(): ActorRole | null {
  const { token, user } = useAuthStore.getState()
  return token && (user?.role === 'owner' || user?.role === 'admin') ? user.role : null
}

function roleLabel(role: WorkspaceMember['role']) {
  return role === 'owner' || role === 'admin' ? 'Admin' : role === 'super_admin' ? 'Platform admin' : 'Member'
}

export function memberStatus(member: WorkspaceMember) {
  return member.removedAt ? 'Removed' : member.isActive ? 'Active' : 'Pending'
}

export function memberEditReason(member: WorkspaceMember, role: ActorRole): string | null {
  if (member.role === 'super_admin') return 'Platform administrators cannot be edited here.'
  if (role === 'admin' && member.role === 'owner') return 'Only owners can edit admin accounts.'
  return null
}

export function lastActiveOwner(member: WorkspaceMember, members: WorkspaceMember[]) {
  return member.role === 'owner' && member.isActive &&
    members.filter((candidate) => candidate.role === 'owner' && candidate.isActive).length <= 1
}

export function memberRemovalReason(member: WorkspaceMember, ownId: string) {
  if (member.id === ownId) return 'You cannot remove yourself.'
  if (member.role === 'owner' || member.role === 'super_admin') return 'Admins and platform administrators cannot be removed here.'
  if (member.removedAt) return 'This member has already been removed.'
  return null
}

const initial = { members: [], loading: false, saving: false, error: null, actionError: null }

export const useWorkspaceMembersStore = create<WorkspaceMembersState>((set, get) => ({
  ...initial,

  load: async () => {
    const token = useAuthStore.getState().token
    if (!token) {
      set({ error: 'Sign in again before loading workspace members.' })
      return
    }
    if (!actorRole()) {
      set({ members: [], error: 'Owner or admin access is required.' })
      return
    }
    const current = ++generation
    const currentSession = session
    const active = () => current === generation && currentSession === session && useAuthStore.getState().token === token
    set({ loading: true, error: null })
    try {
      const members = membersSchema.parse(await request('/me/organization-members', token))
      if (active()) set({ members, error: null })
    } catch (error) {
      if (!active()) return
      if (error instanceof HttpError && error.status === 401) {
        set({ members: [], error: 'Your session was rejected. Sign in again.' })
      } else if (error instanceof HttpError && error.status === 403) {
        set({ members: [], error: 'Owner or admin access is required.' })
      } else {
        set({ error: failure(error, 'Members could not be loaded. Please retry.') })
      }
    } finally {
      if (active()) set({ loading: false })
    }
  },

  invite: async (input) => {
    const token = useAuthStore.getState().token
    const role = actorRole()
    if (!token || !role) return { ok: false, message: 'Owner or admin access is required.' }
    if (get().saving) return { ok: false, message: 'Wait for the current member update to finish.' }
    const parsed = inviteSchema.safeParse(input)
    if (!parsed.success) return { ok: false, message: parsed.error.issues.map((issue) => issue.message).join(', ') }
    if (role !== 'owner' && parsed.data.role !== 'member') {
      return { ok: false, message: 'Only owners can grant admin access.' }
    }
    const { tag, ...invite } = parsed.data
    const current = session
    const active = () => current === session && useAuthStore.getState().token === token
    set({ saving: true, actionError: null })
    try {
      const data = setupTokenSchema.parse(await request('/me/organization-members', token, {
        method: 'POST',
        body: { ...invite, ...(tag ? { tag } : {}) },
      }))
      return active() ? { ok: true, setupToken: data.setupToken } : { ok: false, message: 'Your session changed. Sign in again.' }
    } catch (error) {
      const message = active() ? failure(error, 'Invitation could not be confirmed. Refresh the list before retrying.') : 'Your session changed. Sign in again.'
      if (active()) set({ actionError: message })
      return { ok: false, message }
    } finally {
      if (current === session) set({ saving: false })
    }
  },

  edit: async (memberId, changes) => {
    const token = useAuthStore.getState().token
    const role = actorRole()
    if (!token || !role) return { ok: false, message: 'Owner or admin access is required.' }
    if (get().saving) return { ok: false, message: 'Wait for the current member update to finish.' }
    const member = get().members.find((candidate) => candidate.id === memberId)
    if (!member) return { ok: false, message: 'Refresh the member list before editing.' }
    const reason = memberEditReason(member, role)
    if (reason) return { ok: false, message: reason }
    const parsed = changesSchema.safeParse(changes)
    if (!parsed.success) return { ok: false, message: parsed.error.issues.map((issue) => issue.message).join(', ') }
    if (role !== 'owner' && parsed.data.role && parsed.data.role !== 'member' &&
      !(parsed.data.role === 'admin' && member.role === 'admin')) {
      return { ok: false, message: 'Only owners can grant admin access.' }
    }
    if (parsed.data.role && parsed.data.role !== 'owner' && lastActiveOwner(member, get().members)) {
      return { ok: false, message: 'An organization must keep at least one active admin.' }
    }
    const ownId = useAuthStore.getState().user?.id
    const current = session
    const active = () => current === session && useAuthStore.getState().token === token
    set({ saving: true, actionError: null })
    try {
      const result = updateSchema.parse(await request('/me/organization-members/' + encodeURIComponent(memberId), token, {
        method: 'PATCH',
        body: parsed.data,
      }))
      if (!active()) return { ok: false, message: 'Your session changed. Sign in again.' }
      if (result.member.id !== memberId) throw new Error('Updated member does not match the request.')
      const ownChange = memberId === ownId && member.isActive &&
        (member.name !== result.member.name || member.email !== result.member.email || member.role !== result.member.role)
      if (ownChange && !result.session) throw new Error('Updated account session is missing.')
      if (result.session) {
        const { user, token: newToken } = result.session
        if (memberId !== ownId || user.id !== ownId || user.orgId !== useAuthStore.getState().user?.orgId ||
          user.name !== result.member.name || user.email !== result.member.email || user.role !== result.member.role) {
          throw new Error('Updated account session does not match the member.')
        }
        useAuthStore.setState((state) => ({ token: newToken, user: state.user && { ...state.user, ...user } }))
      }
      set((state) => ({ members: state.members.map((candidate) => candidate.id === memberId ? result.member : candidate) }))
      return { ok: true, ...(result.setupToken ? { setupToken: result.setupToken } : {}) }
    } catch (error) {
      const message = active() ? failure(error, 'Member update could not be confirmed. Refresh before retrying.') : 'Your session changed. Sign in again.'
      if (active()) set({ actionError: message })
      return { ok: false, message }
    } finally {
      if (current === session) set({ saving: false })
    }
  },

  remove: async (memberId) => {
    const token = useAuthStore.getState().token
    const role = actorRole()
    if (!token || !role) return { ok: false, message: 'Owner or admin access is required.' }
    if (get().saving) return { ok: false, message: 'Wait for the current member update to finish.' }
    const member = get().members.find((candidate) => candidate.id === memberId)
    if (!member) return { ok: false, message: 'Refresh the member list before removing.' }
    const ownId = useAuthStore.getState().user?.id
    const reason = memberRemovalReason(member, ownId ?? '')
    if (reason) return { ok: false, message: reason }
    const current = session
    const active = () => current === session && useAuthStore.getState().token === token
    set({ saving: true, actionError: null })
    try {
      const response = z.object({ success: z.literal(true) }).parse(await request(
        '/me/organization-members/' + encodeURIComponent(memberId),
        token,
        { method: 'DELETE' },
      ))
      if (!active()) return { ok: false, message: 'Your session changed. Sign in again.' }
      await get().load()
      return active() && response.success
        ? { ok: true }
        : { ok: false, message: 'Member removal could not be confirmed. Refresh the list before retrying.' }
    } catch (error) {
      const message = active() ? failure(error, 'Member removal could not be confirmed. Refresh before retrying.') : 'Your session changed. Sign in again.'
      if (active()) set({ actionError: message })
      return { ok: false, message }
    } finally {
      if (current === session) set({ saving: false })
    }
  },
}))

onSessionReset(() => {
  ++session
  ++generation
  useWorkspaceMembersStore.setState({ ...initial })
})

export { roleLabel }
