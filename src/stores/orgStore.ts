import { create } from 'zustand'
import { z } from 'zod'
import { request } from '../lib/http'
import { identityImageUrlSchema } from '../lib/schemas'
import { onSessionReset } from '../lib/session'
import { useAuthStore } from './authStore'

const orgSchema = z.object({ id: z.string().min(1), name: z.string(), logoUrl: identityImageUrlSchema.optional().default(null) })
export type Org = z.infer<typeof orgSchema>

interface OrgState {
  org: Org | null
  fetchOrg: () => Promise<void>
}

let generation = 0

export const useOrgStore = create<OrgState>((set) => ({
  org: null,
  fetchOrg: async () => {
    const token = useAuthStore.getState().token
    if (!token) return
    const current = generation
    try {
      const org = orgSchema.parse(await request('/orgs/me', token))
      if (current === generation) set({ org })
    } catch (error) {
      console.warn('Workspace could not be loaded:', error)
    }
  },
}))

onSessionReset(() => {
  ++generation
  useOrgStore.setState({ org: null })
})
