import { create } from 'zustand'
import { z } from 'zod'
import { failure, request } from '../lib/http'
import type { Result } from '../lib/http'
import { identityImageUrlSchema } from '../lib/schemas'
import { onSessionReset } from '../lib/session'
import { useAuthStore } from './authStore'

const orgSchema = z.object({ id: z.string().min(1), name: z.string(), logoUrl: identityImageUrlSchema.optional().default(null) })
export type Org = z.infer<typeof orgSchema>

type OrgChange = { name?: string; logo?: { uri: string; name: string; type: string; size: number }; removeLogo?: boolean }

interface OrgState {
  org: Org | null
  loading: boolean
  saving: boolean
  error: string | null
  fetchOrg: () => Promise<void>
  updateOrg: (change: OrgChange) => Promise<Result>
}

let generation = 0
let latestRequest = 0

export const useOrgStore = create<OrgState>((set, get) => ({
  org: null,
  loading: false,
  saving: false,
  error: null,

  fetchOrg: async () => {
    const token = useAuthStore.getState().token
    if (!token) return
    if (get().loading) return
    const current = generation
    const requestId = ++latestRequest
    set({ loading: true, error: null })
    try {
      const org = orgSchema.parse(await request('/orgs/me', token))
      const user = useAuthStore.getState().user
      if (current !== generation || requestId !== latestRequest || useAuthStore.getState().token !== token) return
      if (user?.orgId !== org.id) throw new Error('Workspace response does not match your session.')
      set({ org })
    } catch (error) {
      if (current === generation && requestId === latestRequest) set({ error: failure(error, 'Workspace details could not be loaded.') })
    } finally {
      if (current === generation && requestId === latestRequest) set({ loading: false })
    }
  },

  updateOrg: async (change) => {
    const { token, user } = useAuthStore.getState()
    const org = get().org
    if (!token || !user) return { ok: false, message: 'Sign in again before updating your workspace.' }
    if (user.role !== 'owner') return { ok: false, message: 'Only workspace owners can change these settings.' }
    if (!org || user.orgId !== org.id) return { ok: false, message: 'Workspace details are not available for your current session.' }
    if (get().saving) return { ok: false, message: 'Wait for the workspace update to finish.' }
    const name = change.name?.trim()
    if (name !== undefined && (name.length < 2 || name.length > 80)) {
      return { ok: false, message: 'Workspace name must be 2 to 80 characters.' }
    }
    if (change.logo && (!(change.logo.size > 0 && change.logo.size <= 2 * 1024 * 1024) ||
      !['image/jpeg', 'image/png', 'image/webp'].includes(change.logo.type))) {
      return { ok: false, message: 'Choose a JPEG, PNG or WebP image up to 2 MB.' }
    }
    if (name === undefined && !change.logo && !change.removeLogo) {
      return { ok: false, message: 'Make a workspace change before saving.' }
    }
    if (change.logo && change.removeLogo) {
      return { ok: false, message: 'Choose either a new logo or remove the current logo.' }
    }

    const current = generation
    const requestId = ++latestRequest
    const active = () => current === generation && requestId === latestRequest && useAuthStore.getState().token === token
    const form = new FormData()
    if (name !== undefined) form.append('name', name)
    if (change.logo) form.append('logo', change.logo)
    if (change.removeLogo) form.append('removeLogo', 'true')
    set({ saving: true, error: null })
    try {
      const updated = orgSchema.parse(await request('/orgs/me', token, { method: 'PATCH', form, timeoutMs: 90000 }))
      if (!active()) return { ok: false, message: 'Your session changed. Check your workspace before retrying.' }
      if (updated.id !== org.id || useAuthStore.getState().user?.orgId !== updated.id) {
        return { ok: false, message: 'The workspace response does not match your current session.' }
      }
      set({ org: updated, error: null })
      return { ok: true }
    } catch (error) {
      return active()
        ? { ok: false, message: failure(error, 'Workspace update could not be confirmed. Check the workspace before retrying.') }
        : { ok: false, message: 'Your session changed. Check your workspace before retrying.' }
    } finally {
      if (current === generation) set({ saving: false })
    }
  },
}))

onSessionReset(() => {
  ++generation
  ++latestRequest
  useOrgStore.setState({ org: null, loading: false, saving: false, error: null })
})
