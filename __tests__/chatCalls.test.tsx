import React from 'react'
import ReactTestRenderer from 'react-test-renderer'
import { Vibration } from 'react-native'
import { ChatCallOverlay } from '../src/components/ChatCallOverlay'
import { holdCall } from '../src/lib/callPresence'
import { request } from '../src/lib/http'
import { useAuthStore } from '../src/stores/authStore'
import { useChatCallsStore, type ChatCall } from '../src/stores/chatCallsStore'
import { useMeetingsStore, type Meeting } from '../src/stores/meetingsStore'

const mockClientId = 'c0ffee00-0000-4000-8000-0000000000ff'
const mockSocket = { connected: false, on: jest.fn(), off: jest.fn(), emit: jest.fn() }
jest.mock('../src/lib/http', () => ({ ...jest.requireActual('../src/lib/http'), request: jest.fn(), uuid: () => mockClientId }))
jest.mock('../src/lib/socket', () => ({ getSocket: () => mockSocket }))

const http = jest.mocked(request)
const me = 'c0ffee00-0000-4000-8000-000000000001'
const partner = 'c0ffee00-0000-4000-8000-000000000002'
const callId = 'c0ffee00-0000-4000-8000-000000000003'
const media = { token: 'livekit-token', serverUrl: 'wss://livekit.example.test' }
const outgoing: ChatCall = {
  id: callId, kind: 'dm', conversationId: partner, callerId: me, title: 'Partner', mode: 'video', revision: 1,
  createdAt: '2030-01-01T10:00:00.000Z', ringUntil: '2030-01-01T10:00:30.000Z', answeredAt: null, endedAt: null, endReason: null,
  participants: [{ id: me, name: 'Me', status: 'accepted' }, { id: partner, name: 'Partner', status: 'ringing' }],
}
const store = useChatCallsStore.getState
let renderer: ReactTestRenderer.ReactTestRenderer | undefined

beforeEach(() => {
  // A call left active by the previous test is left here, before the request mock is cleared.
  http.mockReset().mockResolvedValue(null)
  store().reset()
  http.mockReset()
  useMeetingsStore.getState().reset()
  useAuthStore.setState({ token: 'first-session', user: { id: me, name: 'Me', email: 'me@example.test', orgId: 'private-org-id' } })
})
afterEach(async () => {
  await ReactTestRenderer.act(async () => renderer?.unmount())
  renderer = undefined
  jest.restoreAllMocks()
})

describe('chat calls store', () => {
  it('starts a call with this app instance id and no tenant id, then joins with the server media', async () => {
    http.mockResolvedValueOnce({ call: outgoing, media })

    await store().start('dm', partner, 'video')

    expect(http).toHaveBeenCalledWith('/chat-calls', 'first-session', {
      method: 'POST', body: { kind: 'dm', conversationId: partner, mode: 'video', clientId: mockClientId },
    })
    expect(JSON.stringify(http.mock.calls)).not.toContain('private-org-id')
    expect(store().current?.id).toBe(callId)
    expect(store().media).toEqual({ ...media, callId, camera: true })
  })

  it('refuses unencrypted media servers', async () => {
    http.mockResolvedValueOnce({ call: outgoing, media: { ...media, serverUrl: 'ws://livekit.example.test' } }).mockResolvedValueOnce([])

    await store().start('dm', partner, 'audio')

    expect(store().current).toBeNull()
    expect(store().media).toBeNull()
    expect(store().error).toBe('The call could not be confirmed. Please retry.')
  })

  it('ignores stale revisions and tells the person when the call ends', async () => {
    http.mockResolvedValueOnce({ call: outgoing, media })
    await store().start('dm', partner, 'video')
    const answered = { ...outgoing, revision: 3, answeredAt: '2030-01-01T10:00:05.000Z',
      participants: [outgoing.participants[0], { ...outgoing.participants[1], status: 'accepted' as const }] }

    store().receive(answered)
    store().receive({ ...outgoing, revision: 2 })
    expect(store().current?.revision).toBe(3)

    store().receive({ ...answered, revision: 4, endedAt: '2030-01-01T10:05:00.000Z', endReason: 'completed' })
    expect(store().current).toBeNull()
    expect(store().media).toBeNull()
    expect(store().notice).toBe('Call ended.')
  })

  it('leaves the active call with the session it joined with when the session is reset', async () => {
    http.mockResolvedValueOnce({ call: outgoing, media }).mockResolvedValueOnce({ call: outgoing })
    await store().start('dm', partner, 'video')
    useAuthStore.setState({ token: 'second-session' })

    store().reset()

    expect(http).toHaveBeenLastCalledWith('/chat-calls/' + callId + '/leave', 'first-session', {
      method: 'POST', body: { clientId: mockClientId },
    })
    expect(store().current).toBeNull()
  })

  it('allows only one call at a time across meetings and chat calls', async () => {
    useMeetingsStore.setState({ call: { meetingId: callId, serverUrl: media.serverUrl, token: 'meeting-token' } })
    await store().start('dm', partner, 'audio')
    expect(http).not.toHaveBeenCalled()
    expect(store().error).toBe('Leave your current call before starting another.')

    useMeetingsStore.getState().leave()
    http.mockResolvedValueOnce({ call: outgoing, media })
    await store().start('dm', partner, 'audio')
    const meeting = { id: callId, status: 'scheduled', endedAt: null, endsAt: '2099-01-01T00:00:00.000Z' } as unknown as Meeting
    useMeetingsStore.setState({ selected: meeting })

    expect(await useMeetingsStore.getState().join(callId)).toBe(false)
    expect(http).toHaveBeenCalledTimes(1)
    expect(useMeetingsStore.getState().actionError).toBe('Leave your current chat call before joining a meeting.')
  })
})

describe('chat call overlay', () => {
  const ringing: ChatCall = {
    ...outgoing, kind: 'group', callerId: partner, title: 'Design', mode: 'audio',
    ringUntil: new Date(Date.now() + 30_000).toISOString(),
    participants: [{ id: partner, name: 'Partner', status: 'accepted' }, { id: me, name: 'Me', status: 'ringing' }],
  }

  async function press(label: string) {
    const button = renderer!.root.findAll((node) => typeof node.props.onPress === 'function' &&
      node.findAll((child) => child.props.children === label).length > 0)[0]
    await ReactTestRenderer.act(async () => { await button.props.onPress() })
  }

  async function ring() {
    store().receive(ringing)
    await ReactTestRenderer.act(async () => { renderer = ReactTestRenderer.create(<ChatCallOverlay />) })
  }

  it('rings for an incoming group call and joins it on Accept', async () => {
    const vibrate = jest.spyOn(Vibration, 'vibrate').mockImplementation(() => undefined)
    const cancel = jest.spyOn(Vibration, 'cancel').mockImplementation(() => undefined)
    const accepted = { ...ringing, revision: 2, answeredAt: '2030-01-01T10:00:05.000Z',
      participants: [ringing.participants[0], { ...ringing.participants[1], status: 'accepted' as const }] }
    http.mockImplementation(async (path: string) => path.endsWith('/accept') ? { call: accepted, media } : accepted)
    await ring()

    const text = JSON.stringify(renderer!.toJSON())
    expect(text).toContain('Incoming audio call')
    expect(text).toContain('Partner is calling the group')
    expect(vibrate).toHaveBeenCalledWith([0, 800, 1000], true)

    await press('Accept')

    expect(http).toHaveBeenCalledWith('/chat-calls/' + callId + '/accept', 'first-session', {
      method: 'POST', body: { clientId: mockClientId },
    })
    expect(cancel).toHaveBeenCalled()
    expect(store().media).toEqual({ ...media, callId, camera: false })
    expect(renderer!.root.findAllByProps({ accessibilityLabel: 'Active chat call' }).length).toBeGreaterThan(0)
    expect(JSON.stringify(renderer!.toJSON())).not.toContain('Incoming audio call')
  })

  it('declines without joining the call', async () => {
    jest.spyOn(Vibration, 'vibrate').mockImplementation(() => undefined)
    const declined = { ...ringing, revision: 2,
      participants: [ringing.participants[0], { ...ringing.participants[1], status: 'declined' as const }] }
    http.mockResolvedValueOnce({ call: declined })
    await ring()

    await press('Decline')

    expect(http).toHaveBeenCalledWith('/chat-calls/' + callId + '/decline', 'first-session', {
      method: 'POST', body: { clientId: mockClientId },
    })
    expect(store().current).toBeNull()
    expect(JSON.stringify(renderer!.toJSON())).not.toContain('Incoming audio call')
  })
})

test('meeting presence joins, re-joins a lapsed hold and leaves on cleanup', () => {
  jest.useFakeTimers()
  const socket = { connected: true, on: jest.fn(), off: jest.fn(), emit: jest.fn() }
  const release = holdCall(socket, callId)
  expect(socket.emit).toHaveBeenCalledWith('call:join', { meetingId: callId })

  jest.advanceTimersByTime(25_000)
  const [event, payload, ack] = socket.emit.mock.calls[1]
  expect([event, payload]).toEqual(['call:ping', { meetingId: callId }])
  ack({ ok: false })
  expect(socket.emit).toHaveBeenLastCalledWith('call:join', { meetingId: callId })

  release()
  expect(socket.emit).toHaveBeenLastCalledWith('call:leave', { meetingId: callId })
  expect(socket.off).toHaveBeenCalledWith('presence:bulk', expect.any(Function))
  jest.useRealTimers()
})
