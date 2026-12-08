import { request } from '../src/lib/http'
import { useAuthStore } from '../src/stores/authStore'
import { useNotificationsStore } from '../src/stores/notificationsStore'

jest.mock('../src/lib/http', () => ({ ...jest.requireActual('../src/lib/http'), request: jest.fn() }))
const http = jest.mocked(request)

const me = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Owner',
  email: 'owner@example.test',
  orgId: '00000000-0000-4000-8000-000000000010',
}
const preferences = {
  alertsEnabled: true,
  doNotDisturb: false,
  mutedChannels: [],
  mutedDms: [],
}

beforeEach(() => {
  http.mockReset()
  useAuthStore.setState({ token: 'fixture', user: me })
  useNotificationsStore.getState().reset()
})
afterEach(() => useAuthStore.getState().logout())

test('loads preferences once and saves global alert changes using the preferences endpoint', async () => {
  http.mockResolvedValueOnce(preferences)
  const store = useNotificationsStore.getState()
  expect(await store.load()).toBe(true)
  expect(await useNotificationsStore.getState().load()).toBe(true)
  expect(http).toHaveBeenCalledTimes(1)
  expect(useNotificationsStore.getState()).toMatchObject({ ...preferences, loaded: true })

  http.mockResolvedValueOnce({ ...preferences, alertsEnabled: false })
  expect(await useNotificationsStore.getState().save({ alertsEnabled: false })).toEqual({ ok: true })
  expect(http).toHaveBeenLastCalledWith('/notification-preferences', 'fixture', {
    method: 'PUT',
    body: { alertsEnabled: false },
  })
  expect(useNotificationsStore.getState().alertsEnabled).toBe(false)
})

test('mutes channels and other DMs through the mute endpoint, but never self-DM', async () => {
  http.mockResolvedValueOnce(preferences)
  await useNotificationsStore.getState().load()
  const channelId = '00000000-0000-4000-8000-000000000002'
  http.mockResolvedValueOnce({ ...preferences, mutedChannels: [channelId] })
  expect(await useNotificationsStore.getState().save({ kind: 'channel', conversationId: channelId, muted: true })).toEqual({ ok: true })
  expect(http).toHaveBeenLastCalledWith('/notification-preferences/mute', 'fixture', {
    method: 'PUT',
    body: { kind: 'channel', conversationId: channelId, muted: true },
  })
  expect(useNotificationsStore.getState().mutedChannels).toEqual([channelId])

  expect(await useNotificationsStore.getState().save({ kind: 'dm', conversationId: me.id, muted: true })).toMatchObject({ ok: false })
  expect(http).toHaveBeenCalledTimes(2)
})

test('shows failed changes and retries the same selection without applying unconfirmed state', async () => {
  http.mockResolvedValueOnce(preferences)
  await useNotificationsStore.getState().load()
  const change = { kind: 'dm' as const, conversationId: '00000000-0000-4000-8000-000000000003', muted: true }
  http.mockRejectedValueOnce(new Error('Please retry'))
  expect(await useNotificationsStore.getState().save(change)).toMatchObject({ ok: false, message: 'Please retry' })
  expect(useNotificationsStore.getState()).toMatchObject({ mutedDms: [], failedChange: change, actionError: 'Please retry' })

  http.mockResolvedValueOnce({ ...preferences, mutedDms: [change.conversationId] })
  expect(await useNotificationsStore.getState().retrySave()).toEqual({ ok: true })
  expect(http).toHaveBeenLastCalledWith('/notification-preferences/mute', 'fixture', { method: 'PUT', body: change })
  expect(useNotificationsStore.getState()).toMatchObject({ mutedDms: [change.conversationId], failedChange: null, actionError: null })
})

test('discards a late settings response after sign-out', async () => {
  let finish!: (value: unknown) => void
  http.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
  const loading = useNotificationsStore.getState().load()
  useAuthStore.getState().logout()
  finish(preferences)
  expect(await loading).toBe(false)
  expect(useNotificationsStore.getState()).toMatchObject({ loaded: false, loading: false, mutedChannels: [], mutedDms: [] })
})
