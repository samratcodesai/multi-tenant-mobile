import type * as PushModule from '../src/lib/push'
import { resetSessionData } from '../src/lib/session'
import { flushPendingNavigation, navigationRef, openPushTarget } from '../src/navigation/navigationRef'

jest.mock('../src/lib/http', () => ({ ...jest.requireActual('../src/lib/http'), request: jest.fn() }))

const USER = '11111111-1111-4111-8111-111111111111'
const CHANNEL = '22222222-2222-4222-8222-222222222222'
const TASK = '33333333-3333-4333-8333-333333333333'
const MEETING = '44444444-4444-4444-8444-444444444444'

// The push module keeps per-process state, so every test loads a fresh copy with fresh mocks.
// (resetModules rather than isolateModules: push.ts requires Firebase lazily, after loading.)
function load(configured = true) {
  jest.resetModules()
  require('@react-native-firebase/app').getApps.mockReturnValue(configured ? [{}] : [])
  const loaded = {
    push: require('../src/lib/push') as typeof PushModule,
    resetSession: require('../src/lib/session').resetSessionData as () => void,
    request: require('../src/lib/http').request as jest.Mock,
    messaging: require('@react-native-firebase/messaging') as Record<string, jest.Mock>,
  }
  loaded.request.mockResolvedValue({ ok: true, pushEnabled: true })
  return loaded
}

const tick = () => new Promise<void>((resolve) => setTimeout(() => resolve(), 0))

it('registers the device token from the JWT session and removes it on sign-out', async () => {
  const { push, resetSession, request, messaging } = load()
  push.setPushSessionToken('jwt-1')
  const stop = push.startPush(jest.fn())
  await push.pushIdle()
  expect(request).toHaveBeenCalledWith('/push-devices', 'jwt-1', { method: 'PUT', body: { token: 'fcm-token', platform: 'ios' } })

  push.setPushSessionToken('jwt-2')
  resetSession()
  await push.pushIdle()
  expect(request).toHaveBeenLastCalledWith('/push-devices', 'jwt-2', { method: 'DELETE', body: { token: 'fcm-token' } })
  expect(messaging.deleteToken).toHaveBeenCalledTimes(1)
  stop()
})

it('stays off without Firebase configuration or notification permission', async () => {
  const off = load(false)
  off.push.setPushSessionToken('jwt-1')
  off.push.setupBackgroundPush()
  off.push.startPush(jest.fn())
  await off.push.pushIdle()
  expect(off.messaging.getMessaging).not.toHaveBeenCalled()
  expect(off.request).not.toHaveBeenCalled()

  const denied = load()
  denied.messaging.requestPermission.mockResolvedValueOnce(0)
  denied.push.setPushSessionToken('jwt-1')
  denied.push.startPush(jest.fn())
  await denied.push.pushIdle()
  expect(denied.messaging.getToken).not.toHaveBeenCalled()
  expect(denied.request).not.toHaveBeenCalled()
})

it('does not register a device when the user signs out mid-registration', async () => {
  const { push, resetSession, request, messaging } = load()
  let resolveToken!: (token: string) => void
  messaging.getToken.mockReturnValueOnce(new Promise<string>((resolve) => { resolveToken = resolve }))
  push.setPushSessionToken('jwt-1')
  push.startPush(jest.fn())
  await tick()
  expect(messaging.getToken).toHaveBeenCalled()

  resetSession()
  resolveToken('fcm-token')
  await push.pushIdle()
  expect(request).not.toHaveBeenCalled()
})

it('only opens well-formed notification targets', async () => {
  const { push, messaging } = load()
  messaging.getInitialNotification.mockResolvedValueOnce({ data: { kind: 'meeting', conversationId: MEETING } })
  const onOpen = jest.fn()
  push.setPushSessionToken('jwt-1')
  push.startPush(onOpen)
  await push.pushIdle()
  await tick()

  const opened = messaging.onNotificationOpenedApp.mock.calls[0][1]
  opened({ data: { kind: 'dm', conversationId: USER } })
  opened({ data: { kind: 'dm', conversationId: '../settings' } })
  opened({ data: { kind: 'unknown', conversationId: USER } })
  opened({ data: { kind: 'activity' } })
  expect(onOpen.mock.calls).toEqual([[{ kind: 'meeting', id: MEETING }], [{ kind: 'dm', id: USER }], [{ kind: 'activity' }]])
})

it('routes notification targets to their screens once navigation is ready', () => {
  const ready = jest.spyOn(navigationRef, 'isReady').mockReturnValue(false)
  const navigate = jest.spyOn(navigationRef, 'navigate').mockImplementation(() => {})

  openPushTarget({ kind: 'task', id: TASK })
  resetSessionData()
  ready.mockReturnValue(true)
  flushPendingNavigation()
  expect(navigate).not.toHaveBeenCalled()

  ready.mockReturnValue(false)
  openPushTarget({ kind: 'task', id: TASK })
  ready.mockReturnValue(true)
  flushPendingNavigation()
  openPushTarget({ kind: 'dm', id: USER })
  openPushTarget({ kind: 'mention', id: CHANNEL })
  openPushTarget({ kind: 'meeting', id: MEETING })
  openPushTarget({ kind: 'activity' })
  expect(navigate.mock.calls).toEqual([
    ['TaskDetail', { taskId: TASK }],
    ['DirectMessage', { userId: USER }],
    ['Channel', { channelId: CHANNEL }],
    ['Main', { screen: 'Meetings', params: { meetingId: MEETING } }],
    ['Main', { screen: 'Activity' }],
  ])
})
