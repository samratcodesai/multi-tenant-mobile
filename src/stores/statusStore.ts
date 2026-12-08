import { z } from 'zod'
import { create } from 'zustand'
import { failure, request } from '../lib/http'
import type { Result } from '../lib/http'
import { MAX_STATUS_MESSAGE_LENGTH, publicStatusSchema } from '../lib/presence'
import { onSessionReset } from '../lib/session'
import { useAuthStore } from './authStore'

export const choices = ['available', 'busy', 'do_not_disturb', 'away', 'appear_offline'] as const
const choice = z.enum(choices).nullable()
const fields = { message: z.string().max(MAX_STATUS_MESSAGE_LENGTH).nullable(), expiresAt: z.string().datetime({ offset: true }).nullable() }
const ownStatus = z.object({ status: publicStatusSchema.or(z.literal('appear_offline')), choice, ...fields })
const savedStatus = z.object({ status: choice, ...fields })
type OwnStatus = z.infer<typeof ownStatus>
type Change = { status: OwnStatus['choice'] } | { message: string | null; expiresAt?: string | null }

interface StatusState {
  own: OwnStatus | null
  saving: boolean
  receive: (value: unknown) => void
  save: (change: Change) => Promise<Result>
}

let generation = 0
let expiry: ReturnType<typeof setTimeout> | undefined

function expireMessage() {
  clearTimeout(expiry)
  const { own } = useStatusStore.getState()
  if (!own?.expiresAt) return
  const remaining = Date.parse(own.expiresAt) - Date.now()
  if (remaining > 0) expiry = setTimeout(expireMessage, Math.min(remaining, 2147483647))
  else useStatusStore.setState({ own: { ...own, message: null, expiresAt: null } })
}

export const useStatusStore = create<StatusState>((set, get) => ({
  own: null, saving: false,
  receive: (value) => {
    const parsed = ownStatus.safeParse(value)
    if (!parsed.success) { console.warn('Invalid own presence update'); return }
    set({ own: parsed.data })
    expireMessage()
  },
  save: async (change) => {
    const token = useAuthStore.getState().token
    if (!token || !get().own) return { ok: false, message: 'Reconnect before changing your status.' }
    if (get().saving) return { ok: false, message: 'A status change is still saving.' }
    const version = generation
    set({ saving: true })
    try {
      const saved = savedStatus.parse(await request('/users/me/status', token, { method: 'PATCH', body: change }))
      if (version !== generation) return { ok: false, message: 'Your session changed.' }
      set((state) => ({ own: state.own && { ...state.own, choice: saved.status, message: saved.message, expiresAt: saved.expiresAt } }))
      expireMessage()
      return { ok: true }
    } catch (error) {
      return { ok: false, message: failure(error, 'Could not confirm your saved status.') }
    } finally {
      if (version === generation) set({ saving: false })
    }
  },
}))

onSessionReset(() => {
  ++generation
  clearTimeout(expiry)
  useStatusStore.setState({ own: null, saving: false })
})
