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

type AccountChange =
  | { kind: 'name'; name: string }
  | { kind: 'password'; currentPassword: string; newPassword: string }
  | { kind: 'avatar'; file?: { uri: string; name: string; type: string; size: number } }
  | { kind: 'delete' }

interface AuthState {
  token: string | null
  user: SessionUser | null
  hydrated: boolean
  login: (email: string, password: string) => Promise<Result>
  setPassword: (setupToken: string, password: string, signal?: AbortSignal) => Promise<Result>
  savingAccount: boolean
  changeAccount: (change: AccountChange) => Promise<Result>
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
      savingAccount: false,

      login: async (email, password) => {
        const current = ++generation
        try {
          const data = await request('/auth/login', null, { method: 'POST', body: { email: email.trim().toLowerCase(), password } })
          const session = sessionSchema.parse(data)
          if (current !== generation) return { ok: false, message: 'Your session changed. Please try again.' }
          if (session.user.role !== 'super_admin' && !session.user.orgId) {
            return { ok: false, message: 'This account is not associated with an organization.' }
          }
          set({ token: session.token, user: session.user, savingAccount: false })
          return { ok: true }
        } catch (error) {
          return { ok: false, message: failure(error, 'The server returned an invalid sign-in response. Please try again.') }
        }
      },

      setPassword: async (setupToken, password, signal) => {
        const token = setupToken.trim()
        if (!token || token.length > 4096) {
          return { ok: false, message: 'Open a valid password setup invitation link.' }
        }
        if (password.length < 6 || password.length > 72) {
          return { ok: false, message: 'Password must be between 6 and 72 characters.' }
        }
        const current = ++generation
        try {
          const data = await request('/auth/set-password', null, {
            method: 'POST',
            body: { token, password },
            ...(signal ? { signal } : {}),
          })
          const session = sessionSchema.parse(data)
          if (current !== generation || signal?.aborted) return { ok: false, message: 'Your session changed. Please try again.' }
          if (session.user.role === 'super_admin' || !session.user.orgId) {
            return { ok: false, message: 'This account type is not supported in the mobile app. Your password is set; sign in on the web app.' }
          }
          set({ token: session.token, user: session.user, savingAccount: false })
          return { ok: true }
        } catch (error) {
          if (current !== generation || signal?.aborted) return { ok: false, message: 'Your session changed. Please try again.' }
          return { ok: false, message: failure(error, 'Password setup could not be confirmed. Try signing in before retrying.') }
        }
      },

      changeAccount: async (change) => {
        const { token, user, savingAccount } = get()
        if (!token || !user) return { ok: false, message: 'Sign in again before changing your account.' }
        if (savingAccount) return { ok: false, message: 'Another account change is still saving.' }
        if (change.kind === 'name' && (user.role !== 'owner' || change.name.trim().length < 2)) {
          return { ok: false, message: user.role !== 'owner' ? 'Your name is managed by your organization.' : 'Enter a name of at least two characters.' }
        }
        if (change.kind === 'password' && (!change.currentPassword || change.newPassword.length < 6)) {
          return { ok: false, message: 'Enter your current password and a new password of at least six characters.' }
        }
        const photo = change.kind === 'avatar' ? change.file : undefined
        if (photo && (!['image/jpeg', 'image/png', 'image/webp'].includes(photo.type) || !(photo.size > 0 && photo.size <= 2 * 1024 * 1024))) {
          return { ok: false, message: 'Choose a JPEG, PNG or WebP image up to 2 MB.' }
        }
        const version = generation
        const changed = { ok: false, message: 'Your session changed. Check your account before retrying.' }
        const active = () => generation === version && get().token === token
        set({ savingAccount: true })
        try {
          let data: unknown
          if (change.kind === 'avatar') {
            const form = photo ? new FormData() : undefined
            if (photo) form?.append('file', { uri: photo.uri, type: photo.type, name: photo.name })
            data = await request('/users/me/avatar', token, { method: photo ? 'POST' : 'DELETE', form, timeoutMs: 90000 })
            if (!active()) return changed
            const { avatarUrl } = z.object({ avatarUrl: identityImageUrlSchema }).parse(data)
            set((state) => ({ user: state.user && { ...state.user, avatarUrl } }))
          } else if (change.kind === 'name') {
            data = await request('/users/me', token, { method: 'PATCH', body: { name: change.name.trim() } })
            if (!active()) return changed
            const session = sessionSchema.parse(data)
            if (session.user.id !== user.id || session.user.orgId !== user.orgId) throw new Error('The saved profile does not match your account.')
            set({ user: session.user, token: session.token })
          } else {
            data = change.kind === 'password'
              ? await request('/users/me/password', token, { method: 'PATCH', body: { currentPassword: change.currentPassword, newPassword: change.newPassword } })
              : await request('/users/me', token, { method: 'DELETE' })
            if (!active()) return changed
            z.object({ success: z.literal(true) }).parse(data)
            if (change.kind === 'delete') get().logout()
          }
          return { ok: true }
        } catch (error) {
          return active() ? { ok: false, message: failure(error, 'Update not confirmed. Check your account before retrying.') } : changed
        } finally {
          if (generation === version) set({ savingAccount: false })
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
        set({ token: null, user: null, savingAccount: false })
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
