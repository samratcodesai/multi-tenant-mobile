import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { z } from 'zod'
import { failure, request } from '../lib/http'
import type { Result } from '../lib/http'
import { identityImageUrlSchema } from '../lib/schemas'
import { disconnectSocket } from '../lib/socket'
import { resetSessionData } from '../lib/session'

const sessionSchema = z.object({
  token: z.string().min(1),
  user: z.object({
    id: z.string().min(1),
    name: z.string(),
    email: z.string(),
    orgId: z.string().min(1).nullable(),
    role: z.enum(['super_admin', 'owner', 'admin', 'member']).optional(),
    avatarUrl: identityImageUrlSchema.optional(),
  }),
})
export type SessionUser = z.infer<typeof sessionSchema>['user']

interface AuthState {
  token: string | null
  user: SessionUser | null
  hydrated: boolean
  login: (email: string, password: string) => Promise<Result>
  refreshSession: () => Promise<void>
  setUser: (user: SessionUser) => void
  logout: () => void
}

let generation = 0

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      token: null,
      user: null,
      hydrated: false,

      login: async (email, password) => {
        const current = ++generation
        try {
          const data = await request('/auth/login', null, { method: 'POST', body: { email: email.trim().toLowerCase(), password } })
          const session = sessionSchema.parse(data)
          if (current !== generation) return { ok: false, message: 'Your session changed. Please try again.' }
          if (session.user.role === 'super_admin' || !session.user.orgId) {
            return { ok: false, message: 'Platform admin accounts are not supported in the mobile app yet. Use the web app.' }
          }
          set({ token: session.token, user: session.user })
          return { ok: true }
        } catch (error) {
          return { ok: false, message: failure(error, 'The server returned an invalid sign-in response. Please try again.') }
        }
      },

      // Picks up name, email, role or photo changes made elsewhere without signing out.
      refreshSession: async () => {
        const { token, user } = get()
        if (!token || !user) return
        try {
          const session = sessionSchema.parse(await request('/users/me/session', token))
          const latest = get()
          if (latest.token !== token || session.user.id !== user.id || session.user.orgId !== user.orgId) return
          set({ token: session.token, user: session.user })
        } catch (error) {
          console.warn('Session refresh failed:', error)
        }
      },

      setUser: (user) => set({ user }),

      logout: () => {
        ++generation
        disconnectSocket()
        resetSessionData()
        set({ token: null, user: null })
      },
    }),
    {
      name: 'auth-storage',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ token, user }) => ({ token, user }),
      onRehydrateStorage: () => () => {
        useAuthStore.setState({ hydrated: true })
      },
    },
  ),
)

// A different account (not a refreshed token for the same one) must never see the previous account's data.
useAuthStore.subscribe((state, previous) => {
  if (state.token === previous.token || !previous.token) return
  if (state.user && previous.user && state.user.id === previous.user.id && state.user.orgId === previous.user.orgId) return
  disconnectSocket()
  resetSessionData()
})
