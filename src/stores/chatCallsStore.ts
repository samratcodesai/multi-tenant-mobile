import { create } from 'zustand'
import { z } from 'zod'
import { inOtherCall, registerCallProbe } from '../lib/activeCall'
import { failure, request, uuid } from '../lib/http'
import { onSessionReset } from '../lib/session'
import { useAuthStore } from './authStore'

const dateSchema = z.string().datetime({ offset: true })
export const chatCallSchema = z.object({
  id: z.string().uuid(),
  kind: z.enum(['dm', 'group']),
  conversationId: z.string().uuid(),
  callerId: z.string().uuid(),
  title: z.string(),
  mode: z.enum(['audio', 'video']),
  revision: z.number().int().positive(),
  createdAt: dateSchema,
  ringUntil: dateSchema,
  answeredAt: dateSchema.nullable(),
  endedAt: dateSchema.nullable(),
  endReason: z.enum(['cancelled', 'declined', 'missed', 'completed', 'membership-changed']).nullable(),
  participants: z.array(z.object({
    id: z.string().uuid(),
    name: z.string(),
    status: z.enum(['ringing', 'accepted', 'declined', 'busy', 'missed', 'left']),
  })),
})
// Media must be encrypted, except a LiveKit server on the same machine during development.
// (React Native's URL has no protocol/hostname getters, hence the pattern.)
const serverUrl = z.string().url().regex(/^(wss:\/\/|ws:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$))/i)
const mediaSchema = z.object({ token: z.string().min(1), serverUrl })
const resultSchema = z.object({ call: chatCallSchema, media: mediaSchema.optional() })

export type ChatCall = z.infer<typeof chatCallSchema>
export type ChatCallMode = ChatCall['mode']
export interface ChatCallMedia {
  callId: string
  serverUrl: string
  token: string
  camera: boolean
}

interface ChatCallsState {
  calls: ChatCall[]
  current: ChatCall | null
  media: ChatCallMedia | null
  busy: boolean
  error: string | null
  notice: string | null
  reset: () => void
  refresh: () => Promise<void>
  receive: (value: unknown) => void
  start: (kind: ChatCall['kind'], conversationId: string, mode: ChatCallMode) => Promise<void>
  answer: (call: ChatCall, accept: boolean) => Promise<void>
  leave: () => Promise<void>
  heartbeat: () => Promise<void>
  connectionFailed: (message: string) => void
  dismiss: () => void
}

const initial = {
  calls: [] as ChatCall[],
  current: null as ChatCall | null,
  media: null as ChatCallMedia | null,
  busy: false,
  error: null as string | null,
  notice: null as string | null,
}

let generation = 0
let requestId = 0
// Identifies this app instance to the server, so a call answered here can only be left from here.
let clientId: string | undefined
// The JWT the active call was joined with; a sign-out can still leave the call with it.
let callSession: string | null = null
const revisions = new Map<string, number>()
const client = () => (clientId ??= uuid())

function report(error: unknown) {
  console.warn('Chat call failed:', error)
  return failure(error, 'The call could not be confirmed. Please retry.')
}

function call(token: string, path: string, body?: unknown) {
  return request('/chat-calls' + path, token, body === undefined ? {} : { method: 'POST', body })
}

export function endedText(ended: ChatCall) {
  if (ended.endReason === 'membership-changed') return 'Group membership changed. The call ended to keep it private; start a new call with the current members.'
  if (ended.endReason === 'declined') return 'Call declined.'
  if (ended.endReason === 'missed') return 'No answer. The call has ended.'
  if (ended.endReason === 'cancelled') return 'Call cancelled.'
  return 'Call ended.'
}

export const useChatCallsStore = create<ChatCallsState>((set, get) => ({
  ...initial,

  reset: () => {
    const { current, media } = get()
    if (callSession && clientId && current && !current.endedAt && media) {
      call(callSession, '/' + encodeURIComponent(current.id) + '/leave', { clientId }).catch((error: unknown) => {
        console.warn('Leaving the call during sign-out failed; the server ends it automatically:', error)
      })
    }
    generation += 1
    requestId += 1
    clientId = undefined
    callSession = null
    revisions.clear()
    set({ ...initial })
  },

  dismiss: () => set({ error: null, notice: null }),

  receive: (value) => {
    const parsed = chatCallSchema.safeParse(value)
    if (!parsed.success) {
      set({ error: report(parsed.error) })
      return
    }
    const next = parsed.data
    const self = next.participants.find((participant) => participant.id === useAuthStore.getState().user?.id)
    if (!self) return
    if ((revisions.get(next.id) ?? 0) > next.revision) return
    revisions.set(next.id, next.revision)
    requestId += 1
    const current = get().current
    const stopped = !!next.endedAt || ['left', 'declined', 'missed', 'busy'].includes(self.status)
    set((state) => ({
      calls: stopped
        ? state.calls.filter((entry) => entry.id !== next.id)
        : [...state.calls.filter((entry) => entry.id !== next.id), next],
      ...(current?.id === next.id
        ? { current: stopped ? null : next, ...(stopped ? { media: null, notice: endedText(next) } : {}) }
        : {}),
    }))
  },

  refresh: async () => {
    const token = useAuthStore.getState().token
    if (!token) return
    const session = generation
    const latest = ++requestId
    try {
      const calls = z.array(chatCallSchema).parse(await call(token, ''))
      if (session !== generation || latest !== requestId) return
      const current = get().current
      calls.forEach((entry) => get().receive(entry))
      set((state) => ({ calls: state.calls.filter((entry) => calls.some((active) => active.id === entry.id)) }))
      if (current && !calls.some((entry) => entry.id === current.id)) {
        get().connectionFailed('This call is no longer active or you no longer have access.')
      }
    } catch (error) {
      if (session === generation && latest === requestId) set({ error: report(error) })
    }
  },

  start: async (kind, conversationId, mode) => {
    const token = useAuthStore.getState().token
    if (!token || get().busy) return
    if (get().current || inOtherCall('chat')) {
      set({ error: 'Leave your current call before starting another.' })
      return
    }
    const session = generation
    requestId += 1
    set({ busy: true, error: null, notice: null })
    try {
      const result = resultSchema.parse(await call(token, '', { kind, conversationId, mode, clientId: client() }))
      if (!result.media || result.call.endedAt) throw new Error('The call ended before it could connect.')
      if (session !== generation) return
      get().receive(result.call)
      const latest = get().calls.find((entry) => entry.id === result.call.id)
      if (!latest) {
        set({ notice: 'The call has already ended.' })
        return
      }
      callSession = token
      set({ current: latest, media: { ...result.media, callId: latest.id, camera: mode === 'video' } })
    } catch (error) {
      if (session === generation) {
        set({ error: report(error) })
        await get().refresh()
      }
    } finally {
      if (session === generation) set({ busy: false })
    }
  },

  answer: async (ringing, accept) => {
    const token = useAuthStore.getState().token
    if (!token || get().busy) return
    if (accept && (get().current || inOtherCall('chat'))) {
      set({ error: 'Leave your current call before answering.' })
      return
    }
    const session = generation
    requestId += 1
    set({ busy: true, error: null, notice: null })
    try {
      const path = '/' + encodeURIComponent(ringing.id) + (accept ? '/accept' : '/decline')
      const result = resultSchema.parse(await call(token, path, { clientId: client() }))
      if (session !== generation) return
      get().receive(result.call)
      if (!accept) return
      if (!result.media || result.call.endedAt) {
        set({ notice: endedText(result.call) })
        return
      }
      const latest = get().calls.find((entry) => entry.id === ringing.id)
      if (!latest) {
        set({ notice: 'The call has already ended.' })
        return
      }
      callSession = token
      set({ current: latest, media: { ...result.media, callId: latest.id, camera: ringing.mode === 'video' } })
    } catch (error) {
      if (session === generation) {
        set({ error: report(error) })
        await get().refresh()
      }
    } finally {
      if (session === generation) set({ busy: false })
    }
  },

  leave: async () => {
    const token = useAuthStore.getState().token
    const current = get().current
    if (!token || !current) return
    const session = generation
    requestId += 1
    callSession = null
    set({ media: null, current: null, notice: 'Leaving call…' })
    try {
      const result = resultSchema.parse(await call(token, '/' + encodeURIComponent(current.id) + '/leave', { clientId: client() }))
      if (session !== generation) return
      get().receive(result.call)
      set({ notice: 'You left the call.' })
    } catch (error) {
      if (session === generation) {
        set({ error: report(error) + ' Your microphone and camera are off; the server ends the call session automatically.', notice: null })
      }
    }
  },

  heartbeat: async () => {
    const token = useAuthStore.getState().token
    const current = get().current
    if (!token || !current || !get().media) return
    const session = generation
    callSession = token
    try {
      const latest = chatCallSchema.parse(await call(token, '/' + encodeURIComponent(current.id) + '/heartbeat', { clientId: client() }))
      if (session === generation && get().current?.id === current.id) get().receive(latest)
    } catch (error) {
      if (session === generation && get().current?.id === current.id) get().connectionFailed(report(error))
    }
  },

  connectionFailed: (message) => {
    set({ error: message })
    void get().leave()
  },
}))

onSessionReset(() => useChatCallsStore.getState().reset())
registerCallProbe('chat', () => !!useChatCallsStore.getState().current)
