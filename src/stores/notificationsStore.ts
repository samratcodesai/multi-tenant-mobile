import { create } from 'zustand'
import { z } from 'zod'
import { failure, request } from '../lib/http'
import type { Result } from '../lib/http'
import { onSessionReset } from '../lib/session'
import { useAuthStore } from './authStore'

const preferencesSchema = z.object({
  alertsEnabled: z.boolean(),
  doNotDisturb: z.boolean(),
  mutedChannels: z.array(z.string().uuid()),
  mutedDms: z.array(z.string().uuid()),
})
type Preferences = z.infer<typeof preferencesSchema>
export type NotificationChange =
  | { alertsEnabled: boolean }
  | { kind: 'channel' | 'dm'; conversationId: string; muted: boolean }

interface NotificationsState extends Preferences {
  loaded: boolean
  loading: boolean
  saving: boolean
  error: string | null
  actionError: string | null
  failedChange: NotificationChange | null
  load: (refresh?: boolean) => Promise<boolean>
  save: (change: NotificationChange) => Promise<Result>
  retrySave: () => Promise<Result>
  reset: () => void
}

const initial: Preferences & Pick<NotificationsState, 'loaded' | 'loading' | 'saving' | 'error' | 'actionError' | 'failedChange'> = {
  alertsEnabled: true,
  doNotDisturb: false,
  mutedChannels: [],
  mutedDms: [],
  loaded: false,
  loading: false,
  saving: false,
  error: null,
  actionError: null,
  failedChange: null,
}

let generation = 0
let latestRequest = 0

export const useNotificationsStore = create<NotificationsState>((set, get) => ({
  ...initial,

  reset: () => {
    ++generation
    ++latestRequest
    set({ ...initial })
  },

  load: async (refresh = false) => {
    const token = useAuthStore.getState().token
    if (!token) return false
    if (get().saving || (get().loaded && !refresh)) return get().loaded
    if (get().loading) return false

    const current = generation
    const requestId = ++latestRequest
    set({ loading: true, error: null })
    try {
      const preferences = preferencesSchema.parse(await request('/notification-preferences', token))
      if (current !== generation || requestId !== latestRequest || useAuthStore.getState().token !== token) return false
      set({ ...preferences, loaded: true, error: null })
      return true
    } catch (error) {
      if (current !== generation || requestId !== latestRequest) return false
      const message = failure(error, 'Notification settings could not be loaded.')
      set({ error: message })
      return false
    } finally {
      if (current === generation && requestId === latestRequest) set({ loading: false })
    }
  },

  save: async (change) => {
    const token = useAuthStore.getState().token
    if (!token) return { ok: false, message: 'Sign in again before changing notification settings.' }
    if (!get().loaded) return { ok: false, message: 'Load notification settings before changing them.' }
    if (get().saving) return { ok: false, message: 'Another notification setting is still saving.' }
    if ('kind' in change && change.kind === 'dm' && change.conversationId === useAuthStore.getState().user?.id) {
      return { ok: false, message: 'Your private notes cannot be muted.' }
    }

    const current = generation
    const requestId = ++latestRequest
    const active = () => current === generation && requestId === latestRequest && useAuthStore.getState().token === token
    set({ saving: true, loading: false, actionError: null })
    try {
      const isMute = 'kind' in change
      const preferences = preferencesSchema.parse(await request(
        isMute ? '/notification-preferences/mute' : '/notification-preferences',
        token,
        { method: 'PUT', body: change },
      ))
      if (!active()) return { ok: false, message: 'Your session changed. Check your settings before retrying.' }
      set({ ...preferences, loaded: true, error: null, actionError: null, failedChange: null })
      return { ok: true }
    } catch (error) {
      if (!active()) return { ok: false, message: 'Your session changed. Check your settings before retrying.' }
      const message = failure(error, 'The notification setting could not be confirmed. Retry your selection.')
      set({ actionError: message, failedChange: change })
      return { ok: false, message }
    } finally {
      if (current === generation) set({ saving: false })
    }
  },

  retrySave: async () => {
    const change = get().failedChange
    return change ? get().save(change) : { ok: false, message: 'There is no notification change to retry.' }
  },
}))

onSessionReset(() => useNotificationsStore.getState().reset())
