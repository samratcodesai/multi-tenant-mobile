import { create } from 'zustand'
import { z } from 'zod'
import { failure, request } from '../lib/http'
import type { Result } from '../lib/http'
import { HttpError } from '../lib/http'
import { identityImageUrlSchema } from '../lib/schemas'
import { onSessionReset } from '../lib/session'
import { useAuthStore } from './authStore'

const organizationSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  createdAt: z.string().datetime({ offset: true }),
})
const organizationsSchema = z.array(organizationSchema.extend({ memberCount: z.number().int().nonnegative() }))
const memberSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  email: z.string().email(),
  avatarUrl: identityImageUrlSchema.optional(),
  role: z.enum(['super_admin', 'owner', 'admin', 'member']),
  tag: z.string().nullable(),
  isActive: z.boolean(),
  removedAt: z.string().datetime({ offset: true }).nullable(),
})
const detailSchema = z.object({
  organization: organizationSchema,
  members: z.array(memberSchema),
})
const createdSchema = z.object({ setupToken: z.string().min(1) })
const renamedSchema = z.object({ id: z.string().min(1), name: z.string().min(1) })
const updatedSchema = z.object({ member: memberSchema, setupToken: z.string().min(1).optional() })
const setupLinkSchema = z.object({ setupToken: z.string().min(1) })

export const organizationNameSchema = z.object({
  name: z.string().trim().min(1, 'Enter an organization name').max(200, 'Use at most 200 characters'),
})
export const renameOrganizationSchema = z.object({
  name: z.string().trim().min(2, 'Use at least 2 characters').max(80, 'Use at most 80 characters'),
})
export const createOrganizationSchema = z.object({
  name: organizationNameSchema.shape.name,
  ownerName: z.string().trim().min(2, 'Full name must be at least 2 characters'),
  principalEmail: z.string().trim().toLowerCase().email('Enter a valid owner email').max(254),
})
export const platformMemberChangesSchema = z.object({
  name: z.string().trim().min(2, 'Full name must be at least 2 characters').optional(),
  email: z.string().trim().toLowerCase().email('Enter a valid email').max(254).optional(),
  tag: z.string().trim().max(60, 'Job title must be at most 60 characters').optional(),
  isActive: z.boolean().optional(),
  role: z.enum(['owner', 'member']).optional(),
}).refine((value) => Object.values(value).some((field) => field !== undefined), 'Provide a member change to save')

export type PlatformOrganization = z.infer<typeof organizationsSchema>[number]
export type PlatformMember = z.infer<typeof memberSchema>
export type PlatformOrganizationDetail = z.infer<typeof detailSchema>
export type PlatformMemberChanges = z.input<typeof platformMemberChangesSchema>
type CreateResult = Result & { setupToken?: string }
type UpdateResult = Result & { setupToken?: string }

interface PlatformAdminState {
  organizations: PlatformOrganization[]
  loading: boolean
  creating: boolean
  error: string | null
  needsLogin: boolean
  detail: PlatformOrganizationDetail | null
  detailLoading: boolean
  detailError: string | null
  saving: boolean
  load: (token: string) => Promise<void>
  createOrganization: (token: string, name: string, principalEmail: string, ownerName: string) => Promise<CreateResult>
  loadOrganization: (token: string, organizationId: string) => Promise<void>
  renameOrganization: (token: string, organizationId: string, name: string) => Promise<Result>
  updateMember: (token: string, organizationId: string, memberId: string, changes: PlatformMemberChanges) => Promise<UpdateResult>
  replaceSetupLink: (token: string, organizationId: string, memberId: string) => Promise<UpdateResult>
  reset: () => void
}

const initial = {
  organizations: [],
  loading: false,
  creating: false,
  error: null,
  needsLogin: false,
  detail: null,
  detailLoading: false,
  detailError: null,
  saving: false,
}
let session = 0
let listGeneration = 0
let detailGeneration = 0

const organizationUrl = (id: string) => '/super-admin/organizations/' + encodeURIComponent(id)

function isCurrentAdmin(token: string) {
  const auth = useAuthStore.getState()
  return auth.token === token && auth.user?.role === 'super_admin'
}

function messageFrom(error: unknown, fallback: string) {
  return failure(error, fallback)
}

function isAuthFailure(error: unknown) {
  return error instanceof HttpError && (error.status === 401 || error.status === 403)
}

export function isLastActiveOwner(member: PlatformMember, members: PlatformMember[]) {
  return member.role === 'owner' && member.isActive &&
    members.filter((candidate) => candidate.role === 'owner' && candidate.isActive).length <= 1
}

export function memberStatus(member: PlatformMember) {
  return member.removedAt ? 'Deactivated' : member.isActive ? 'Active' : 'Pending'
}

export const usePlatformAdminStore = create<PlatformAdminState>((set, get) => ({
  ...initial,

  reset: () => {
    ++session
    ++listGeneration
    ++detailGeneration
    set({ ...initial, organizations: [] })
  },

  load: async (token) => {
    if (!isCurrentAdmin(token)) {
      set({ organizations: [], detail: null, loading: false, needsLogin: true })
      return
    }
    const current = ++listGeneration
    const currentSession = session
    const active = () => current === listGeneration && currentSession === session && isCurrentAdmin(token)
    set({ loading: true, error: null, needsLogin: false })
    try {
      const organizations = organizationsSchema.parse(await request('/super-admin/organizations', token))
      if (active()) set({ organizations, error: null })
    } catch (error) {
      if (!active()) return
      if (isAuthFailure(error)) {
        set({ organizations: [], detail: null, error: null, needsLogin: true })
        return
      }
      set({
        organizations: [],
        error: messageFrom(error, 'Organizations could not be loaded. Please retry.'),
        needsLogin: false,
      })
    } finally {
      if (active()) set({ loading: false })
    }
  },

  createOrganization: async (token, name, principalEmail, ownerName) => {
    if (!isCurrentAdmin(token)) {
      set({ organizations: [], detail: null, needsLogin: true })
      return { ok: false, message: 'Platform admin access is required. Sign in again.' }
    }
    if (get().creating || get().saving) return { ok: false, message: 'Wait for the current change to finish.' }
    const parsed = createOrganizationSchema.safeParse({ name, principalEmail, ownerName })
    if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message }
    const currentSession = session
    const active = () => currentSession === session && isCurrentAdmin(token)
    set({ creating: true, error: null })
    try {
      const result = createdSchema.parse(await request('/super-admin/organizations', token, {
        method: 'POST',
        body: parsed.data,
      }))
      return active()
        ? { ok: true, setupToken: result.setupToken }
        : { ok: false, message: 'Your session changed. Sign in again.' }
    } catch (error) {
      if (!active()) return { ok: false, message: 'Your session changed. Sign in again.' }
      if (isAuthFailure(error)) set({ organizations: [], detail: null, needsLogin: true })
      return { ok: false, message: messageFrom(error, 'Organization creation could not be confirmed. Refresh before retrying.') }
    } finally {
      if (currentSession === session) set({ creating: false })
    }
  },

  loadOrganization: async (token, organizationId) => {
    if (!isCurrentAdmin(token)) {
      set({ organizations: [], detail: null, detailLoading: false, needsLogin: true })
      return
    }
    const current = ++detailGeneration
    const currentSession = session
    const active = () => current === detailGeneration && currentSession === session && isCurrentAdmin(token)
    const keep = get().detail?.organization.id === organizationId
    set({ detailLoading: true, detailError: null, needsLogin: false, ...(keep ? {} : { detail: null }) })
    try {
      const detail = detailSchema.parse(await request(organizationUrl(organizationId), token))
      if (!active()) return
      if (detail.organization.id !== organizationId) throw new Error('Organization response does not match the request.')
      set({ detail, detailError: null })
    } catch (error) {
      if (!active()) return
      if (isAuthFailure(error)) {
        set({ organizations: [], detail: null, detailError: null, needsLogin: true })
        return
      }
      set({
        detail: null,
        detailError: messageFrom(error, 'The organization could not be loaded. Please retry.'),
      })
    } finally {
      if (active()) set({ detailLoading: false })
    }
  },

  renameOrganization: async (token, organizationId, name) => {
    if (!isCurrentAdmin(token)) {
      set({ organizations: [], detail: null, needsLogin: true })
      return { ok: false, message: 'Platform admin access is required. Sign in again.' }
    }
    if (get().saving || get().creating) return { ok: false, message: 'Wait for the current change to finish.' }
    const parsed = renameOrganizationSchema.safeParse({ name })
    if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message }
    const currentSession = session
    const active = () => currentSession === session && isCurrentAdmin(token)
    set({ saving: true })
    try {
      const renamed = renamedSchema.parse(await request(organizationUrl(organizationId), token, {
        method: 'PATCH',
        body: parsed.data,
      }))
      if (!active()) return { ok: false, message: 'Your session changed. Sign in again.' }
      if (renamed.id !== organizationId) return { ok: false, message: 'The server returned a different organization. Refresh and retry.' }
      const detail = get().detail
      if (detail?.organization.id === organizationId) {
        set({ detail: { ...detail, organization: { ...detail.organization, name: renamed.name } } })
      }
      set({ organizations: get().organizations.map((row) => row.id === organizationId ? { ...row, name: renamed.name } : row) })
      return { ok: true }
    } catch (error) {
      if (!active()) return { ok: false, message: 'Your session changed. Sign in again.' }
      if (isAuthFailure(error)) set({ organizations: [], detail: null, needsLogin: true })
      return { ok: false, message: messageFrom(error, 'Rename could not be confirmed. Refresh before retrying.') }
    } finally {
      if (currentSession === session) set({ saving: false })
    }
  },

  updateMember: async (token, organizationId, memberId, changes) => {
    if (!isCurrentAdmin(token)) {
      set({ organizations: [], detail: null, needsLogin: true })
      return { ok: false, message: 'Platform admin access is required. Sign in again.' }
    }
    if (get().saving || get().creating) return { ok: false, message: 'Wait for the current change to finish.' }
    const detail = get().detail
    if (detail?.organization.id !== organizationId) return { ok: false, message: 'Refresh the organization before editing members.' }
    const member = detail.members.find((candidate) => candidate.id === memberId)
    if (!member) return { ok: false, message: 'Refresh the member list before editing.' }
    if (member.id === useAuthStore.getState().user?.id) return { ok: false, message: 'You cannot change your own account here.' }
    if (member.role === 'super_admin') return { ok: false, message: 'Platform administrators cannot be edited here.' }
    const parsed = platformMemberChangesSchema.safeParse(changes)
    if (!parsed.success) return { ok: false, message: parsed.error.issues.map((issue) => issue.message).join(', ') }
    if (isLastActiveOwner(member, detail.members) &&
      (parsed.data.role === 'member' || parsed.data.isActive === false)) {
      return { ok: false, message: 'An organization must keep at least one active admin.' }
    }
    const currentSession = session
    const active = () => currentSession === session && isCurrentAdmin(token)
    set({ saving: true })
    try {
      const result = updatedSchema.parse(await request(organizationUrl(organizationId) + '/members/' + encodeURIComponent(memberId), token, {
        method: 'PATCH',
        body: parsed.data,
      }))
      if (!active()) return { ok: false, message: 'Your session changed. Sign in again.' }
      if (result.member.id !== memberId) return { ok: false, message: 'The server returned a different member. Refresh and retry.' }
      const currentDetail = get().detail
      if (currentDetail?.organization.id === organizationId) {
        set({ detail: { ...currentDetail, members: currentDetail.members.map((row) => row.id === memberId ? result.member : row) } })
      }
      return { ok: true, ...(result.setupToken ? { setupToken: result.setupToken } : {}) }
    } catch (error) {
      if (!active()) return { ok: false, message: 'Your session changed. Sign in again.' }
      if (isAuthFailure(error)) set({ organizations: [], detail: null, needsLogin: true })
      return { ok: false, message: messageFrom(error, 'Member update could not be confirmed. Refresh before retrying.') }
    } finally {
      if (currentSession === session) set({ saving: false })
    }
  },

  replaceSetupLink: async (token, organizationId, memberId) => {
    if (!isCurrentAdmin(token)) {
      set({ organizations: [], detail: null, needsLogin: true })
      return { ok: false, message: 'Platform admin access is required. Sign in again.' }
    }
    if (get().saving || get().creating) return { ok: false, message: 'Wait for the current change to finish.' }
    const detail = get().detail
    const member = detail?.organization.id === organizationId
      ? detail.members.find((candidate) => candidate.id === memberId)
      : undefined
    if (!member) return { ok: false, message: 'Refresh the member list before creating a setup link.' }
    if (member.id === useAuthStore.getState().user?.id) return { ok: false, message: 'You cannot change your own account here.' }
    if (member.role === 'super_admin') return { ok: false, message: 'Platform administrators cannot be edited here.' }
    if (member.isActive || member.removedAt) return { ok: false, message: 'Setup links are only available for pending members.' }
    const currentSession = session
    const active = () => currentSession === session && isCurrentAdmin(token)
    set({ saving: true })
    try {
      const result = setupLinkSchema.parse(await request(
        organizationUrl(organizationId) + '/members/' + encodeURIComponent(memberId) + '/setup-link',
        token,
        { method: 'POST' },
      ))
      return active()
        ? { ok: true, setupToken: result.setupToken }
        : { ok: false, message: 'Your session changed. Sign in again.' }
    } catch (error) {
      if (!active()) return { ok: false, message: 'Your session changed. Sign in again.' }
      if (isAuthFailure(error)) set({ organizations: [], detail: null, needsLogin: true })
      return { ok: false, message: messageFrom(error, 'Setup link could not be created. Please retry.') }
    } finally {
      if (currentSession === session) set({ saving: false })
    }
  },
}))

onSessionReset(() => usePlatformAdminStore.getState().reset())
