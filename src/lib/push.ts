import { PermissionsAndroid, Platform } from 'react-native'
import type { Messaging, RemoteMessage } from '@react-native-firebase/messaging'
import { request } from './http'
import { onSessionReset } from './session'

type MessagingApi = typeof import('@react-native-firebase/messaging')
type AppApi = typeof import('@react-native-firebase/app')
type Loaded = { api: MessagingApi; messaging: Messaging }

export type PushTarget =
  | { kind: 'dm' | 'mention' | 'task' | 'meeting'; id: string }
  | { kind: 'activity' }

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Turns the data of a tapped notification into somewhere to go; anything unexpected is ignored. */
export function pushTarget(data: unknown): PushTarget | null {
  if (typeof data !== 'object' || data === null) return null
  const { kind, conversationId } = data as Record<string, unknown>
  if (kind === 'activity') return { kind }
  if (kind !== 'dm' && kind !== 'mention' && kind !== 'task' && kind !== 'meeting') return null
  return typeof conversationId === 'string' && ID.test(conversationId) ? { kind, id: conversationId } : null
}

let loaded: Loaded | null | undefined

// Firebase is optional: without google-services.json / GoogleService-Info.plist there is no default
// app (or, on iOS, no native module at all), and the app simply runs without push notifications.
function loadMessaging(): Loaded | null {
  if (loaded !== undefined) return loaded
  try {
    const app: AppApi = require('@react-native-firebase/app')
    if (app.getApps().length === 0) {
      loaded = null
    } else {
      const api: MessagingApi = require('@react-native-firebase/messaging')
      loaded = { api, messaging: api.getMessaging() }
    }
  } catch {
    loaded = null
  }
  return loaded
}

/** Called from index.js: Android needs a background handler registered before the app renders. */
export function setupBackgroundPush() {
  const firebase = loadMessaging()
  // The system tray shows the notification; the app catches up through the API when it opens.
  if (firebase) firebase.api.setBackgroundMessageHandler(firebase.messaging, async () => {})
}

let session: string | null = null
let device: { fcmToken: string; sessionToken: string } | null = null
let generation = 0
let queue: Promise<void> = Promise.resolve()
let initialChecked = false

// Registering and unregistering run one at a time so signing out never races a registration.
function enqueue(task: () => Promise<void>) {
  queue = queue.then(task).catch((error) => console.warn('Push notifications:', error))
  return queue
}

/** Keeps the latest JWT for the signed-in user; refreshed tokens are used for later requests. */
export function setPushSessionToken(token: string | null) {
  session = token
  if (device && token) device.sessionToken = token
}

async function permitted({ api, messaging }: Loaded) {
  if (Platform.OS === 'android') {
    if (Number(Platform.Version) < 33) return true
    return (await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS)) === PermissionsAndroid.RESULTS.GRANTED
  }
  const status = await api.requestPermission(messaging)
  return status === api.AuthorizationStatus.AUTHORIZED || status === api.AuthorizationStatus.PROVISIONAL
}

function registerDevice() {
  const run = generation
  return enqueue(async () => {
    const firebase = loadMessaging()
    const sessionToken = session
    const platform = Platform.OS
    if (!firebase || !sessionToken || run !== generation || (platform !== 'android' && platform !== 'ios')) return
    if (!(await permitted(firebase))) return
    const fcmToken = await firebase.api.getToken(firebase.messaging)
    if (run !== generation) return
    device = { fcmToken, sessionToken }
    // The server takes the workspace and user from the JWT; the device only sends its token.
    await request('/push-devices', sessionToken, { method: 'PUT', body: { token: fcmToken, platform } })
  })
}

function unregisterDevice() {
  generation++
  const previous = device && { ...device }
  device = null
  if (!previous) return
  enqueue(async () => {
    try {
      await request('/push-devices', previous.sessionToken, { method: 'DELETE', body: { token: previous.fcmToken } })
    } catch (error) {
      console.warn('Push notifications: could not unregister this device:', error)
    }
    // Rotating the token also stops delivery if the request above could not reach the server.
    const firebase = loadMessaging()
    if (firebase) await firebase.api.deleteToken(firebase.messaging)
  })
}

onSessionReset(unregisterDevice)

/** Registers this device for the signed-in user and reports notification taps. Returns a cleanup. */
export function startPush(onOpen: (target: PushTarget) => void) {
  const firebase = loadMessaging()
  if (!firebase) return () => {}
  const { api, messaging } = firebase
  const open = (message: RemoteMessage | null) => {
    const target = pushTarget(message?.data)
    if (target) onOpen(target)
  }
  registerDevice()
  const stopRefresh = api.onTokenRefresh(messaging, () => {
    registerDevice()
  })
  const stopOpened = api.onNotificationOpenedApp(messaging, open)
  if (!initialChecked) {
    initialChecked = true
    api.getInitialNotification(messaging).then(open, (error) => console.warn('Push notifications:', error))
  }
  return () => {
    stopRefresh()
    stopOpened()
  }
}

/** Resolves once queued registration work has finished (used by tests). */
export function pushIdle() {
  return queue
}
