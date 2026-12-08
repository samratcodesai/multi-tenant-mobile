import { create } from 'zustand'
import { z } from 'zod'
import { inOtherCall, registerCallProbe } from '../lib/activeCall'
import { failure, query, request } from '../lib/http'
import { onSessionReset } from '../lib/session'
import { useAuthStore } from './authStore'

export const meetingResponses = ['accepted', 'tentative', 'declined'] as const
export type MeetingResponse = typeof meetingResponses[number]
export type MeetingView = 'upcoming' | 'past' | 'cancelled'

const dateSchema = z.string().datetime({ offset: true })
export const meetingSchema = z.object({
  id: z.string().uuid(),
  organizerId: z.string().uuid(),
  organizerName: z.string(),
  title: z.string().min(1).max(120),
  description: z.string().max(2000),
  inviteeIds: z.array(z.string().uuid()).max(20),
  startsAt: dateSchema,
  endsAt: dateSchema,
  status: z.enum(['scheduled', 'cancelled']),
  version: z.number().int().positive(),
  endedAt: dateSchema.nullable().optional(),
  cleanupPending: z.boolean().optional(),
  responses: z.record(z.string().uuid(), z.enum(meetingResponses)).default({}),
  createdAt: dateSchema,
})
const meetingPageSchema = z.object({
  items: z.array(meetingSchema).max(30),
  hasMore: z.boolean(),
})
const joinSchema = z.object({ serverUrl: z.string().url(), token: z.string().min(1) })
export type Meeting = z.infer<typeof meetingSchema>
export interface MeetingDraft {
  title: string
  description: string
  inviteeIds: string[]
  startsAt: string
  endsAt: string
}
export interface MeetingCall {
  meetingId: string
  serverUrl: string
  token: string
}

interface MeetingsState {
  items: Meeting[]
  calendarItems: Meeting[]
  selected: Meeting | null
  view: MeetingView
  page: number
  hasMore: boolean
  loading: boolean
  calendarLoading: boolean
  detailLoading: boolean
  saving: boolean
  error: string | null
  calendarError: string | null
  actionError: string | null
  call: MeetingCall | null
  load: (view?: MeetingView, page?: number) => Promise<void>
  loadCalendar: (from: Date, to: Date) => Promise<void>
  detail: (id: string) => Promise<void>
  save: (draft: MeetingDraft, current?: Meeting) => Promise<Meeting | null>
  cancel: (meeting: Meeting) => Promise<boolean>
  respond: (id: string, response: MeetingResponse) => Promise<boolean>
  join: (id: string) => Promise<boolean>
  leave: () => void
  clearActionError: () => void
  reset: () => void
}

const initial = {
  items: [] as Meeting[],
  calendarItems: [] as Meeting[],
  selected: null as Meeting | null,
  view: 'upcoming' as MeetingView,
  page: 0,
  hasMore: false,
  loading: false,
  calendarLoading: false,
  detailLoading: false,
  saving: false,
  error: null as string | null,
  calendarError: null as string | null,
  actionError: null as string | null,
  call: null as MeetingCall | null,
}

let generation = 0
let listRequest = 0
let calendarRequest = 0
let detailRequest = 0
let callRequest = 0

function activeSession(version: number, token: string) {
  return version === generation && useAuthStore.getState().token === token
}

async function getCalendar(token: string, from: Date, to: Date) {
  const items = new Map<string, Meeting>()
  for (let page = 0; ; page += 1) {
    const data = meetingPageSchema.parse(await request('/meetings/calendar' + query({
      from: from.toISOString(),
      to: to.toISOString(),
      page: String(page),
    }), token))
    data.items.forEach((meeting) => items.set(meeting.id, meeting))
    if (!data.hasMore) return [...items.values()]
    if (!data.items.length) throw new Error('The calendar returned an incomplete page. Please refresh.')
  }
}

export const useMeetingsStore = create<MeetingsState>((set, get) => ({
  ...initial,
  reset: () => {
    generation += 1
    listRequest += 1
    calendarRequest += 1
    detailRequest += 1
    callRequest += 1
    set({ ...initial })
  },
  clearActionError: () => set({ actionError: null }),
  load: async (requestedView = get().view, requestedPage = get().page) => {
    const token = useAuthStore.getState().token
    if (!token) return
    const version = generation
    const current = ++listRequest
    set({ view: requestedView, page: requestedPage, loading: true, error: null })
    try {
      const data = meetingPageSchema.parse(await request('/meetings' + query({
        view: requestedView,
        page: String(requestedPage),
      }), token))
      if (activeSession(version, token) && current === listRequest) {
        set({ ...data, loading: false, error: null })
      }
    } catch (error) {
      if (activeSession(version, token) && current === listRequest) {
        set({ loading: false, error: failure(error, 'Meetings could not be loaded. Please retry.') })
      }
    }
  },
  loadCalendar: async (from, to) => {
    const token = useAuthStore.getState().token
    if (!token) return
    const version = generation
    const current = ++calendarRequest
    set({ calendarLoading: true, calendarError: null })
    try {
      const calendarItems = await getCalendar(token, from, to)
      if (activeSession(version, token) && current === calendarRequest) {
        set({ calendarItems, calendarLoading: false, calendarError: null })
      }
    } catch (error) {
      if (activeSession(version, token) && current === calendarRequest) {
        set({ calendarLoading: false, calendarError: failure(error, 'This week could not be loaded. Please retry.') })
      }
    }
  },
  detail: async (id) => {
    const token = useAuthStore.getState().token
    if (!token) return
    const version = generation
    const current = ++detailRequest
    if (get().selected?.id !== id) set({ selected: null, call: null })
    set({ detailLoading: true, error: null })
    try {
      const selected = meetingSchema.parse(await request('/meetings/' + encodeURIComponent(id), token))
      if (activeSession(version, token) && current === detailRequest) {
        set({ selected, detailLoading: false, error: null })
        if (selected.status === 'cancelled' || selected.endedAt || Date.parse(selected.endsAt) <= Date.now()) {
          set({ call: null })
        }
      }
    } catch (error) {
      if (activeSession(version, token) && current === detailRequest) {
        set({ selected: null, detailLoading: false, call: null, error: failure(error, 'Meeting details could not be loaded.') })
      }
    }
  },
  save: async (draft, currentMeeting) => {
    const token = useAuthStore.getState().token
    if (!token || get().saving) return null
    const version = generation
    set({ saving: true, actionError: null })
    try {
      const saved = meetingSchema.parse(await request(
        currentMeeting ? '/meetings/' + encodeURIComponent(currentMeeting.id) : '/meetings',
        token,
        { method: currentMeeting ? 'PUT' : 'POST', body: { ...draft, ...(currentMeeting ? { version: currentMeeting.version } : {}) } },
      ))
      if (!activeSession(version, token)) return null
      detailRequest += 1
      set((state) => ({
        selected: saved,
        call: null,
        items: state.items.map((item) => item.id === saved.id ? saved : item),
        calendarItems: state.calendarItems.map((item) => item.id === saved.id ? saved : item),
      }))
      await get().load()
      return activeSession(version, token) ? saved : null
    } catch (error) {
      if (activeSession(version, token)) set({ actionError: failure(error, 'Meeting could not be saved. Please retry.') })
      return null
    } finally {
      if (activeSession(version, token)) set({ saving: false })
    }
  },
  cancel: async (meeting) => {
    const token = useAuthStore.getState().token
    if (!token || get().saving) return false
    const version = generation
    set({ saving: true, actionError: null })
    try {
      const cancelled = meetingSchema.parse(await request('/meetings/' + encodeURIComponent(meeting.id) + '/cancel', token, {
        method: 'PUT',
        body: { version: meeting.version },
      }))
      if (!activeSession(version, token)) return false
      detailRequest += 1
      set((state) => ({
        selected: cancelled,
        call: null,
        items: state.items.map((item) => item.id === cancelled.id ? cancelled : item),
        calendarItems: state.calendarItems.map((item) => item.id === cancelled.id ? cancelled : item),
      }))
      await get().load()
      return activeSession(version, token)
    } catch (error) {
      if (activeSession(version, token)) set({ actionError: failure(error, 'Meeting could not be cancelled. Please retry.') })
      return false
    } finally {
      if (activeSession(version, token)) set({ saving: false })
    }
  },
  respond: async (id, response) => {
    const token = useAuthStore.getState().token
    if (!token || get().saving) return false
    const version = generation
    set({ saving: true, actionError: null })
    try {
      const result = meetingSchema.parse(await request('/meetings/' + encodeURIComponent(id) + '/response', token, {
        method: 'PUT',
        body: { response },
      }))
      if (!activeSession(version, token)) return false
      set((state) => ({
        selected: state.selected?.id === id ? { ...state.selected, responses: result.responses } : state.selected,
        items: state.items.map((item) => item.id === id ? { ...item, responses: result.responses } : item),
        calendarItems: state.calendarItems.map((item) => item.id === id ? { ...item, responses: result.responses } : item),
      }))
      return true
    } catch (error) {
      if (activeSession(version, token)) set({ actionError: failure(error, 'Your response could not be saved. Please retry.') })
      return false
    } finally {
      if (activeSession(version, token)) set({ saving: false })
    }
  },
  join: async (id) => {
    const token = useAuthStore.getState().token
    const meeting = get().selected
    if (!token || get().saving || !meeting || meeting.id !== id || meeting.status !== 'scheduled' ||
      meeting.endedAt || Date.parse(meeting.endsAt) <= Date.now()) return false
    if (inOtherCall('meeting')) {
      set({ actionError: 'Leave your current chat call before joining a meeting.' })
      return false
    }
    const version = generation
    const current = ++callRequest
    set({ saving: true, actionError: null })
    try {
      const callDetails = joinSchema.parse(await request('/meetings/' + encodeURIComponent(id) + '/join', token, { method: 'POST' }))
      if (!activeSession(version, token) || current !== callRequest || get().selected?.id !== id) return false
      if (get().selected?.status !== 'scheduled' || get().selected?.endedAt) {
        set({ actionError: 'This meeting has ended or was cancelled. Refresh meeting details before joining.' })
        return false
      }
      set({ call: { ...callDetails, meetingId: id } })
      return true
    } catch (error) {
      if (activeSession(version, token)) set({ actionError: failure(error, 'Meeting call could not be joined. Check your connection and try again.') })
      return false
    } finally {
      if (activeSession(version, token)) set({ saving: false })
    }
  },
  leave: () => {
    callRequest += 1
    set({ call: null })
  },
}))

onSessionReset(() => useMeetingsStore.getState().reset())
registerCallProbe('meeting', () => !!useMeetingsStore.getState().call)
