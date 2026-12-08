import { request } from '../src/lib/http'
import { useAuthStore } from '../src/stores/authStore'
import { useMeetingsStore } from '../src/stores/meetingsStore'
import type { Meeting, MeetingDraft } from '../src/stores/meetingsStore'

jest.mock('../src/lib/http', () => ({
  request: jest.fn(),
  query: (params: Record<string, string | undefined>) => {
    const values = Object.entries(params).filter((entry): entry is [string, string] => entry[1] !== undefined)
    return values.length ? '?' + values.map(([key, value]) => encodeURIComponent(key) + '=' + encodeURIComponent(value)).join('&') : ''
  },
  failure: (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback,
}))

const requestMock = jest.mocked(request)
const organizerId = 'c0ffee00-0000-4000-8000-000000000001'
const inviteeId = 'c0ffee00-0000-4000-8000-000000000002'
const meetingId = 'c0ffee00-0000-4000-8000-000000000003'
const meeting: Meeting = {
  id: meetingId,
  organizerId,
  organizerName: 'Organizer',
  title: 'Planning',
  description: 'Plan the launch',
  inviteeIds: [inviteeId],
  startsAt: '2030-01-02T18:00:00.000Z',
  endsAt: '2030-01-02T19:00:00.000Z',
  status: 'scheduled',
  version: 3,
  responses: {},
  createdAt: '2029-12-01T10:00:00.000Z',
}
const draft: MeetingDraft = {
  title: 'Planning',
  description: 'Plan the launch',
  inviteeIds: [inviteeId],
  startsAt: meeting.startsAt,
  endsAt: meeting.endsAt,
}

beforeEach(() => {
  useMeetingsStore.getState().reset()
  useAuthStore.setState({
    token: 'test-session-token',
    user: { id: organizerId, name: 'Organizer', email: 'organizer@example.test', orgId: 'private-org-id' },
  })
  requestMock.mockReset()
})

afterAll(() => {
  useMeetingsStore.getState().reset()
})

describe('mobile meetings contract', () => {
  it('loads only the authenticated user’s meetings without sending a tenant identifier', async () => {
    requestMock.mockResolvedValue({ items: [meeting], hasMore: false })

    await useMeetingsStore.getState().load('upcoming', 0)

    expect(requestMock).toHaveBeenCalledWith('/meetings?view=upcoming&page=0', 'test-session-token')
    expect(JSON.stringify(requestMock.mock.calls[0])).not.toContain('private-org-id')
    expect(useMeetingsStore.getState().items).toEqual([meeting])
  })

  it('creates meetings with the existing request shape and no client-supplied tenant id', async () => {
    requestMock.mockResolvedValueOnce(meeting)
      .mockResolvedValueOnce({ items: [meeting], hasMore: false })

    expect(await useMeetingsStore.getState().save(draft)).toEqual(meeting)
    expect(requestMock).toHaveBeenNthCalledWith(1, '/meetings', 'test-session-token', {
      method: 'POST',
      body: draft,
    })
    expect(JSON.stringify(requestMock.mock.calls[0])).not.toContain('private-org-id')
  })

  it('sends versioned updates and cancellation through the web API routes', async () => {
    requestMock.mockResolvedValueOnce({ ...meeting, version: 4 })
      .mockResolvedValueOnce({ items: [{ ...meeting, version: 4 }], hasMore: false })

    const saved = await useMeetingsStore.getState().save(draft, meeting)

    expect(saved?.version).toBe(4)
    expect(requestMock).toHaveBeenNthCalledWith(1, '/meetings/' + meetingId, 'test-session-token', {
      method: 'PUT',
      body: { ...draft, version: 3 },
    })

    const cancelled = { ...meeting, status: 'cancelled' as const, version: 4 }
    requestMock.mockResolvedValueOnce(cancelled)
      .mockResolvedValueOnce({ items: [cancelled], hasMore: false })
    expect(await useMeetingsStore.getState().cancel(meeting)).toBe(true)
    expect(requestMock).toHaveBeenNthCalledWith(3, '/meetings/' + meetingId + '/cancel', 'test-session-token', {
      method: 'PUT',
      body: { version: 3 },
    })
  })

  it('stores the server-authoritative attendee responses', async () => {
    const updated = { ...meeting, responses: { [inviteeId]: 'accepted' as const } }
    useAuthStore.setState({
      token: 'invitee-session-token',
      user: { id: inviteeId, name: 'Invitee', email: 'invitee@example.test', orgId: 'private-org-id' },
    })
    useMeetingsStore.setState({ selected: meeting })
    requestMock.mockResolvedValue(updated)

    expect(await useMeetingsStore.getState().respond(meetingId, 'accepted')).toBe(true)
    expect(requestMock).toHaveBeenCalledWith('/meetings/' + meetingId + '/response', 'invitee-session-token', {
      method: 'PUT',
      body: { response: 'accepted' },
    })
    expect(useMeetingsStore.getState().selected?.responses).toEqual(updated.responses)
  })

  it('uses the server-issued LiveKit credentials only after an authorized join', async () => {
    useMeetingsStore.setState({ selected: meeting })
    requestMock.mockResolvedValue({ serverUrl: 'wss://livekit.example.test', token: 'ephemeral-call-token' })

    expect(await useMeetingsStore.getState().join(meetingId)).toBe(true)
    expect(requestMock).toHaveBeenCalledWith('/meetings/' + meetingId + '/join', 'test-session-token', { method: 'POST' })
    expect(useMeetingsStore.getState().call).toEqual({
      meetingId,
      serverUrl: 'wss://livekit.example.test',
      token: 'ephemeral-call-token',
    })
    expect(JSON.stringify(requestMock.mock.calls)).not.toContain('private-org-id')
  })

  it('does not request LiveKit credentials before an accessible meeting is selected', async () => {
    expect(await useMeetingsStore.getState().join(meetingId)).toBe(false)
    expect(requestMock).not.toHaveBeenCalled()
    expect(useMeetingsStore.getState().call).toBeNull()
  })

  it('loads a seven-day calendar using explicit timezone-aware dates', async () => {
    requestMock.mockResolvedValue({ items: [meeting], hasMore: false })
    const from = new Date('2030-01-01T00:00:00.000Z')
    const to = new Date('2030-01-08T00:00:00.000Z')

    await useMeetingsStore.getState().loadCalendar(from, to)

    expect(requestMock).toHaveBeenCalledWith(
      '/meetings/calendar?from=' + encodeURIComponent(from.toISOString()) +
        '&to=' + encodeURIComponent(to.toISOString()) + '&page=0',
      'test-session-token',
    )
    expect(useMeetingsStore.getState().calendarItems).toEqual([meeting])
  })
})
