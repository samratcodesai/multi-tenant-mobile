import React from 'react'
import ReactTestRenderer from 'react-test-renderer'
import { ActivityScreen } from '../src/screens/ActivityScreen'
import { ActionButton, Note } from '../src/components/FormControls'
import { useAuthStore } from '../src/stores/authStore'
import { request } from '../src/lib/http'

jest.setTimeout(15000)

const mockNavigate = jest.fn()
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
  useFocusEffect: (effect: () => void | (() => void)) => {
    const react = jest.requireActual<typeof React>('react')
    react.useEffect(effect, [effect])
  },
}))
jest.mock('../src/lib/http', () => ({ ...jest.requireActual('../src/lib/http'), request: jest.fn() }))
const http = jest.mocked(request)
let renderer: ReactTestRenderer.ReactTestRenderer
const item = {
  id: '00000000-0000-4000-8000-000000000001', sequence: '20',
  actorId: 'author', actorName: 'Colleague', kind: 'dm', conversationId: 'partner', conversationName: '',
  messageId: 'message', preview: 'A new update', readAt: null, createdAt: '2026-12-07T10:00:00.000Z',
}
const page = { items: [item], nextCursor: null, watermark: '20', unreadCount: 1 }

beforeEach(() => {
  http.mockReset()
  mockNavigate.mockReset()
  useAuthStore.setState({ token: 'fixture', user: { id: 'me', name: 'Me', email: 'me@example.test', orgId: 'workspace' } })
})
afterEach(async () => {
  await ReactTestRenderer.act(async () => renderer?.unmount())
  useAuthStore.getState().logout()
})

test.each(['dm', 'mention'])('opens the %s conversation only after its notification is marked read', async (kind) => {
  http.mockResolvedValueOnce({ ...page, items: [{ ...item, kind }] })
  await ReactTestRenderer.act(async () => { renderer = ReactTestRenderer.create(<ActivityScreen />) })
  http.mockRejectedValueOnce(new Error('Please retry'))
  await ReactTestRenderer.act(async () => {
    await renderer.root.findByProps({ label: 'Open conversation' }).props.onPress()
  })
  expect(mockNavigate).not.toHaveBeenCalled()
  expect(renderer.root.findAllByType(Note).some((node) => node.props.text === 'Please retry')).toBe(true)

  http.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({
    ...page, items: [{ ...item, kind, readAt: '2026-12-07T10:01:00.000Z' }], unreadCount: 0,
  })
  await ReactTestRenderer.act(async () => {
    await renderer.root.findByProps({ label: 'Open conversation' }).props.onPress()
  })
  expect(mockNavigate).toHaveBeenCalledWith(kind === 'dm' ? 'DirectMessage' : 'Channel',
    kind === 'dm' ? { userId: 'partner' } : { channelId: 'partner' })
})

test('task and meeting updates open their own detail screens', async () => {
  http.mockResolvedValueOnce({ ...page, items: [
    { ...item, kind: 'meeting', conversationId: 'meeting-id' },
    { ...item, id: '00000000-0000-4000-8000-000000000002', kind: 'task', conversationId: 'task-id' },
  ] })
  await ReactTestRenderer.act(async () => { renderer = ReactTestRenderer.create(<ActivityScreen />) })
  const buttons = renderer.root.findAllByType(ActionButton)
  expect(buttons.filter((button) => button.props.label === 'Mark read')).toHaveLength(2)
  expect(buttons.some((button) => button.props.label === 'Open conversation')).toBe(false)
  expect(buttons.some((button) => button.props.label === 'Open task')).toBe(true)
  expect(buttons.some((button) => button.props.label === 'Open meeting')).toBe(true)

  http.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({
    ...page, items: [
      { ...item, kind: 'meeting', conversationId: 'meeting-id' },
      { ...item, id: '00000000-0000-4000-8000-000000000002', kind: 'task', conversationId: 'task-id', readAt: '2026-12-07T10:01:00.000Z' },
    ],
  })
  await ReactTestRenderer.act(async () => {
    await renderer.root.findByProps({ label: 'Open task' }).props.onPress()
  })
  expect(mockNavigate).toHaveBeenCalledWith('TaskDetail', { taskId: 'task-id' })

  http.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({
    ...page, items: [{ ...item, kind: 'meeting', conversationId: 'meeting-id', readAt: '2026-12-07T10:01:00.000Z' }],
    unreadCount: 0,
  })
  await ReactTestRenderer.act(async () => {
    await renderer.root.findByProps({ label: 'Open meeting' }).props.onPress()
  })
  expect(mockNavigate).toHaveBeenLastCalledWith('Main', { screen: 'Meetings', params: { meetingId: 'meeting-id' } })
})

test('leaving Activity while marking a notification read does not navigate after the screen closes', async () => {
  http.mockResolvedValueOnce(page)
  await ReactTestRenderer.act(async () => { renderer = ReactTestRenderer.create(<ActivityScreen />) })
  let finish!: (value: unknown) => void
  http.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
  let opening!: Promise<void>
  await ReactTestRenderer.act(async () => {
    opening = renderer.root.findByProps({ label: 'Open conversation' }).props.onPress()
  })
  await ReactTestRenderer.act(async () => renderer.unmount())
  http.mockResolvedValueOnce({ unreadCount: 0 })
  await ReactTestRenderer.act(async () => { finish({ ok: true }); await opening })
  expect(mockNavigate).not.toHaveBeenCalled()
})
